import QuotaRing from "../shared/QuotaRing";
import { bandFor } from "../shared/quotaPalette";
import AnimatedValue from "../shared/AnimatedValue";
import { useRefreshPulse } from "../shared/useRefreshPulse";
import {stockTone} from "../modules/stocks/presentation";
import {cycleDisplayedStock} from "../modules/stocks/stockSelection";
import { planCanvas, type CanvasLayout } from "./geometry";
import type { CSSProperties } from "react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  getModules,
  type AppModule,
  type OrbMetric,
} from "./registry";
import { installNativeVisibilitySync, markAttention } from "./activity";
import { readActiveModule, writeActiveModule,readPresentation,type Presentation } from "./settings";
import {
  COLLAPSED_SIZE,setWindowModule,setWindowPresentation,cycleWindowPresentation,setWindowAlwaysVisible,WINDOW_NOTICE_EVENT,
  configureWindowCanvas,
  onWindowLayout,
  installEdgeSnap,
  resizeWindow,
  restoreSavedPosition,
  recoverWindowFromAttachment,
  readPointerState,
  type NativePointerState,
} from "./window";
import {installShortcutEvents} from "./shortcuts";
import WindowFrame from "./WindowFrame";
import {cancelPanelGesture, useWindowDrag} from "./useWindowDrag";
import DockFeedback from "./DockFeedback";
import DockedMetric from "./DockedMetric";
import {useGlobal} from "./GlobalContext";
import Sparkline from "../shared/Sparkline";

// Key this component by module ID: each module metric hook owns a different
// hook list, so changing modules must start a fresh component instance.
function OrbButton({
  module,
  onOpen,
  onHoverOpen,
  presentation="mini",
}: {
  module: AppModule;
  onOpen: () => void;
  onHoverOpen: () => void;
  presentation?:Presentation;
}) {
  const metric: OrbMetric | null = module.useOrbMetric();
  const rawQuota=metric?.ring?.percent;
  const quotaPercent=typeof rawQuota==="number"&&Number.isFinite(rawQuota)?Math.max(0,Math.min(100,rawQuota)):null;
  const hasQuota=quotaPercent!==null;
  const pulse=useRefreshPulse(module.id as "codex" | "stocks");
  const weeklyText=metric?.rows?.[0]?.value??"—";
  const weeklyPercent=/^\d+(?:\.\d+)?%$/.test(weeklyText)?Number.parseFloat(weeklyText):null;
  const hoverTimer = useRef<number | null>(null);
  const clearHover = () => {
    if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  };
  useEffect(() => () => { if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current); }, []);

  return (
    <main className={`orb-shell ${presentation==="mini"?`is-dock-chip density-${presentation}`:""}`}>
      <button
        className={`app-orb tier-${metric?.tier ?? "unknown"} ${presentation==="mini"?`is-dock-chip density-${presentation}`:""}`}
        aria-label={metric?.label}
        onPointerEnter={(event) => {
          markAttention();
          if (event.pointerType === "mouse" && event.buttons===0) {
            clearHover();
            hoverTimer.current = window.setTimeout(() => {
              onHoverOpen();
            }, 180);
          }
        }}
        onPointerDown={clearHover}
        onPointerLeave={clearHover}
        onClick={onOpen}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onOpen();
          }
        }}
        onDragStart={(event) => event.preventDefault()}
      >
        {presentation==="mini"?<DockedMetric metric={metric} moduleId={module.id}/>:<>
        <span className="compact-heading">{metric?.heading ?? module.id}</span>
        {metric?.ring ? (
          <span className="compact-quota">
            <QuotaRing percent={hasQuota?quotaPercent:null} size={100} label={metric.ring.label} pulse={pulse}/>
            <span className="compact-quota-aside">
              <span className="compact-weekly" data-band={weeklyPercent===null?"unknown":bandFor(weeklyPercent).id}><span>{metric.rows?.[0]?.name}</span><strong><AnimatedValue text={weeklyText}/></strong></span>
              <span className="compact-quota-reset">
                {metric.reset ? <>
                  <span className="compact-reset-heading"><span>{metric.reset.label}</span><small>{metric.reset.timezone}</small></span>
                  <span className="compact-reset-date">{metric.reset.at}</span>
                </> : metric.note}
              </span>
            </span>
          </span>
        ) : metric?.rows?.length ? (
          <span className={`compact-rows ${pulse?"is-refresh-pulse":""}`}>
            {metric.rows.map((row, index) => (
              <span className={`compact-row tier-text-${row.tier ?? "blue"}`} key={row.key??row.name??index} data-change-intensity={row.changePct===undefined?undefined:stockTone(row.changePct).intensity}
                style={row.changePct===undefined?undefined:stockTone(row.changePct).style as CSSProperties}>
                <span className="compact-name">{row.name}</span>
                {row.chart && <Sparkline {...row.chart} label={row.name} />}
                <span className="compact-price"><strong><AnimatedValue text={row.value}/></strong>{row.amount&&<small><AnimatedValue text={row.amount}/></small>}</span>
                {row.change && <span className="compact-change"><AnimatedValue text={row.change}/></span>}
              </span>
            ))}
          </span>
        ) : <span className="compact-empty">{metric?.label ?? "—"}</span>}
        {metric?.note && !metric.ring && <span className="compact-note">{metric.note}</span>}
        </>}
      </button>
    </main>
  );
}

/**
 * Runs an async setup once and disposes its teardown, even if the disposer
 * resolves after unmount. Both the edge-snap listener and the native visibility
 * listener are async to install, and the naive version of this leaks whichever
 * one resolves late.
 */
function useAsyncCleanup(setup: () => Promise<(() => void) | null>): void {
  const setupRef = useRef(setup);
  setupRef.current = setup;
  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | null = null;
    void setupRef.current().then((stop) => {
      if (!stop) return;
      if (disposed) stop();
      else cleanup = stop;
    });
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, []);
}

const TRANSITION_MS=260;
export default function App() {
  const modules=getModules();
  const {language}=useGlobal();const zh=language==="zh";
  const [menuOpen,setMenuOpen]=useState(false);const menuRef=useRef<HTMLDivElement>(null);
  const menuOpenRef=useRef(false);menuOpenRef.current=menuOpen;
  const [noticeText,setNoticeText]=useState("");
  const noticeTimer=useRef<number|null>(null);
  const clearNotice=useCallback(()=>{
    if(noticeTimer.current!==null)window.clearTimeout(noticeTimer.current);
    noticeTimer.current=null;setNoticeText("");
  },[]);
  const showNotice=useCallback((message:string)=>{
    if(noticeTimer.current!==null)window.clearTimeout(noticeTimer.current);
    setNoticeText(message);
    noticeTimer.current=message?window.setTimeout(()=>{noticeTimer.current=null;setNoticeText("");},5000):null;
  },[]);
  const [activeModuleId,setActiveModuleId]=useState(()=>readActiveModule()??modules[0]?.id??"");
  const activeModuleIdRef=useRef(activeModuleId);
  const switchQueue=useRef<Promise<unknown>>(Promise.resolve());
  const nativeVisibleRef=useRef(true);
  const activeModule=modules.find(module=>module.id===activeModuleId)??modules[0];
  const canvasSize={width:Math.max(COLLAPSED_SIZE.width,...modules.map(module=>module.cardSize.width)),
    height:Math.max(COLLAPSED_SIZE.height,...modules.map(module=>module.cardSize.height))};
  const fallback=planCanvas({x:(canvasSize.width-COLLAPSED_SIZE.width)/2,y:(canvasSize.height-COLLAPSED_SIZE.height)/2,...COLLAPSED_SIZE},
    canvasSize,activeModule?.cardSize??COLLAPSED_SIZE,{x:0,y:0,...canvasSize});
  const [layout,setLayout]=useState<CanvasLayout>(fallback);
  const attachedRef=useRef(0);
  const [ready,setReady]=useState(false);
  const [expanded,setExpanded]=useState(false);
  const [closing,setClosing]=useState(false);
  const expandedRef=useRef(false);
  const openingRef=useRef(false);
  const openingSequence=useRef(0);
  const sequence=useRef(0);
  const closeTimer=useRef<number|null>(null);
  const closeEpoch=useRef(0);
  const leaveTimer=useRef<number|null>(null);
  const suppressHoverUntil=useRef(0);
  const pressed=useRef(false);
  const nativeDrag=useRef(false);
  const pointerInside=useRef(false);
  const resumeAutoCloseAt=useRef(0);
  const [pointerHeld,setPointerHeld]=useState(false);

  const cancelAutoClose=useCallback(()=>{
    closeEpoch.current++;
    if(closeTimer.current!==null) window.clearTimeout(closeTimer.current);
    if(leaveTimer.current!==null) window.clearTimeout(leaveTimer.current);
    closeTimer.current=null;leaveTimer.current=null;
    setClosing(false);
  },[]);

  const closePanel=useCallback((suppressHover=true)=>{
    if(!suppressHover&&(pressed.current||nativeDrag.current))return;
    cancelAutoClose();sequence.current++;
    if(suppressHover)suppressHoverUntil.current=Date.now()+TRANSITION_MS+900;
    openingRef.current=false;
    setClosing(true);
    const epoch=closeEpoch.current;
    closeTimer.current=window.setTimeout(async()=>{
      const current=++sequence.current;
      // The compact content is already in its final position. This only clips
      // unused canvas pixels; it never resizes/moves the WebView.
      let next:CanvasLayout|undefined;
      try{next=await resizeWindow(COLLAPSED_SIZE);}catch(error){if(current===sequence.current){setClosing(false);showNotice(String(error));}return;}
      if(current!==sequence.current || epoch!==closeEpoch.current) {
        if(expandedRef.current && activeModule) {
          const restored=await resizeWindow(activeModule.cardSize);
          if(restored)setLayout(restored);
        }
        return;
      }
      if(next) setLayout(next);
      suppressHoverUntil.current=suppressHover ? Date.now()+900 : 0;
      expandedRef.current=false;setExpanded(false);setClosing(false);
    },TRANSITION_MS);
  },[cancelAutoClose,activeModule,showNotice]);

  const openPanel=useCallback(async()=>{
    cancelAutoClose();
    if(!activeModule || openingRef.current) return;
    if(expandedRef.current) {sequence.current++;return;}
    openingRef.current=true;
    const current=++sequence.current;
    openingSequence.current=current;
    try{
      const next=await resizeWindow(activeModule.cardSize);
      if(current!==sequence.current)return;
      if(next)setLayout(next);
      expandedRef.current=true;setExpanded(true);markAttention();
    }catch(error){if(current===sequence.current)showNotice(String(error));}
    finally{if(openingSequence.current===current)openingRef.current=false;}
  },[cancelAutoClose,activeModule,showNotice]);

  const scheduleAutoClose=useCallback(()=>{
    if(menuOpenRef.current||!nativeVisibleRef.current||pressed.current||nativeDrag.current)return;
    if(openingRef.current) {
      sequence.current++;openingRef.current=false;
      void resizeWindow(COLLAPSED_SIZE);
    }
    if(!expandedRef.current) return;
    cancelAutoClose();leaveTimer.current=window.setTimeout(()=>closePanel(false),Math.max(400,resumeAutoCloseAt.current-Date.now()));
  },[cancelAutoClose,closePanel]);

  const beginSelection=useCallback(()=>{
    pressed.current=true;setPointerHeld(true);cancelAutoClose();
  },[cancelAutoClose]);
  const releaseSelection=useCallback((pointer?:NativePointerState)=>{
    if(!pressed.current||nativeDrag.current)return;
    pressed.current=false;setPointerHeld(false);
    if(pointer)pointerInside.current=pointer.inside;
    resumeAutoCloseAt.current=Date.now()+800;
    if(!pointerInside.current)scheduleAutoClose();
  },[scheduleAutoClose]);
  const beginWindowDrag=useCallback(()=>{
    nativeDrag.current=true;clearNotice();beginSelection();
  },[beginSelection,clearNotice]);
  const endWindowDrag=useCallback((pointer?:NativePointerState)=>{
    nativeDrag.current=false;releaseSelection(pointer);
  },[releaseSelection]);
  const dragHandlers=useWindowDrag(beginSelection,beginWindowDrag,endWindowDrag);
  useEffect(()=>{
    if(!expanded || closing)cancelPanelGesture();
  },[expanded,closing]);
  useEffect(()=>{
    const release=()=>releaseSelection();
    window.addEventListener("pointerup",release,true);
    window.addEventListener("pointercancel",release,true);
    return ()=>{window.removeEventListener("pointerup",release,true);window.removeEventListener("pointercancel",release,true);};
  },[releaseSelection]);
  useEffect(()=>{
    if(!pointerHeld)return;
    let stopped=false;let pending=false;
    const timer=window.setInterval(async()=>{
      if(pending||nativeDrag.current)return;pending=true;
      try {const pointer=await readPointerState();
        if(!stopped&&!nativeDrag.current&&pointer&&!pointer.pressed){
          cancelPanelGesture();
          releaseSelection(pointer);
        }
      } catch { /* DOM release still works if native state is temporarily unavailable. */ }
      finally {pending=false;}
    },120);
    return ()=>{stopped=true;window.clearInterval(timer);};
  },[pointerHeld,releaseSelection]);

  useEffect(()=>{
    setWindowModule(activeModuleIdRef.current);configureWindowCanvas(canvasSize);
    let stopped=false;
    const off=onWindowLayout(next=>{
      if(stopped)return;
      const revision=next.docked?(next.dockRevision??1):0;
      if(revision&&revision!==attachedRef.current||attachedRef.current&&!next.docked){
        cancelAutoClose();sequence.current++;openingRef.current=false;
        expandedRef.current=false;setExpanded(false);setClosing(false);
        suppressHoverUntil.current=Date.now()+850;
      }
      attachedRef.current=revision;setLayout(next);
    });
    void restoreSavedPosition().then(()=>resizeWindow(COLLAPSED_SIZE)).then(next=>{
      if(stopped) return;
      if(next)setLayout(next);setReady(true);
    });
    return ()=>{stopped=true;off();};
    // Canvas dimensions are stable for the registered module set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  useEffect(()=>{
    window.addEventListener("blur",scheduleAutoClose);
    const key=(event:KeyboardEvent)=>{if(event.key==="Escape"){setMenuOpen(false);closePanel();}};
    window.addEventListener("keydown",key);
    return ()=>{window.removeEventListener("blur",scheduleAutoClose);window.removeEventListener("keydown",key);};
  },[scheduleAutoClose,closePanel]);
  useEffect(()=>()=>{sequence.current++;cancelAutoClose();},[cancelAutoClose]);
  useAsyncCleanup(installEdgeSnap);
  useAsyncCleanup(installNativeVisibilitySync);

  const selectModule=useCallback(async(id:string)=>{
    const module=modules.find(item=>item.id===id);if(!module)return;
    cancelAutoClose();
    const current=++sequence.current;
    setWindowModule(id);
    let next:CanvasLayout|undefined;
    try{next=await resizeWindow(expandedRef.current?module.cardSize:COLLAPSED_SIZE);}
    catch(error){setWindowModule(activeModuleIdRef.current);showNotice(String(error));return;}
    if(current!==sequence.current)return;
    if(next)setLayout(next);
    activeModuleIdRef.current=id;setActiveModuleId(id);writeActiveModule(id);
  },[modules,cancelAutoClose,showNotice]);
  const shortcutCallbacks=useRef({cycle:()=>{},visibility:(_visible:boolean)=>{},cycleStock:()=>{},cyclePresentation:()=>{},recoverAttached:()=>{}});
  shortcutCallbacks.current={
    cycle:()=>{
      switchQueue.current=switchQueue.current.then(async()=>{
        const index=modules.findIndex(module=>module.id===activeModuleIdRef.current);
        const next=modules[(index+1)%modules.length];if(next)await selectModule(next.id);
      }).catch(error=>console.error("Module shortcut failed",error));
    },
    cycleStock:()=>{if(activeModuleIdRef.current==="stocks")cycleDisplayedStock();},
    cyclePresentation:()=>{
      switchQueue.current=switchQueue.current.then(async()=>{
        setMenuOpen(false);clearNotice();cancelAutoClose();
        const next=await cycleWindowPresentation();if(next)setLayout(next);
        closePanel();
      }).catch(error=>showNotice(String(error)));
    },
    visibility:visible=>{
      nativeVisibleRef.current=visible;cancelAutoClose();
      if(visible)resumeAutoCloseAt.current=Date.now()+800;
      else cancelPanelGesture();
    },
    recoverAttached:()=>{
      nativeVisibleRef.current=true;cancelAutoClose();setMenuOpen(false);clearNotice();
      nativeDrag.current=false;pressed.current=false;setPointerHeld(false);
      sequence.current++;openingRef.current=false;expandedRef.current=false;setExpanded(false);setClosing(false);
      resumeAutoCloseAt.current=Date.now()+1000;
      void recoverWindowFromAttachment()
        .then(next=>{if(next)setLayout(next);}).catch(error=>showNotice(String(error)));
    },
  };
  useAsyncCleanup(()=>installShortcutEvents(()=>shortcutCallbacks.current.cycle(),visible=>shortcutCallbacks.current.visibility(visible),()=>shortcutCallbacks.current.cycleStock(),()=>shortcutCallbacks.current.cyclePresentation(),()=>shortcutCallbacks.current.recoverAttached()));
  useEffect(()=>{
    if(!menuOpen)return;
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const outside=(event:globalThis.PointerEvent)=>{if(!menuRef.current?.contains(event.target as Node))setMenuOpen(false);};
    window.addEventListener('pointerdown',outside);return ()=>window.removeEventListener('pointerdown',outside);
  },[menuOpen]);
  useEffect(()=>{
    const message=(event:Event)=>showNotice((event as CustomEvent<string>).detail);
    window.addEventListener(WINDOW_NOTICE_EVENT,message);
    return ()=>{if(noticeTimer.current!==null)window.clearTimeout(noticeTimer.current);window.removeEventListener(WINDOW_NOTICE_EVENT,message);};
  },[showNotice]);
  const openMenu=()=>{cancelAutoClose();void openPanel().then(()=>setMenuOpen(true));};
  const chooseDensity=async(value:Presentation)=>{setMenuOpen(false);clearNotice();try{const next=await setWindowPresentation(value);if(next)setLayout(next);closePanel();}catch(error){showNotice(String(error));}};
  if(!activeModule)return null;
  const visibleDetail=expanded&&!closing;
  const presentation=layout.presentation??(layout.docked?"mini":"card");
  const inset=layout.insets;
  const surfaceStyle={left:layout.detail.x,top:layout.detail.y,width:layout.detail.width,height:layout.detail.height,
    "--clip-top":`${inset.top}px`,"--clip-right":`${inset.right}px`,"--clip-bottom":`${inset.bottom}px`,"--clip-left":`${inset.left}px` } as CSSProperties;
  return <div className={`interaction-zone ${visibleDetail?"is-expanded":"is-compact"} ${expanded||closing?"is-morphing":""} ${ready?"is-ready":""} ${layout.docked?"is-docked":""} density-${presentation}`}
    data-module={activeModule.id} data-presentation={presentation} data-attachment={layout.attachment??"free"} data-host-id={layout.hostId}
    onContextMenu={event=>{event.preventDefault();openMenu();}}
    style={{width:canvasSize.width,height:canvasSize.height}}
    {...dragHandlers}
    onPointerEnter={()=>{pointerInside.current=true;if(Date.now()>=suppressHoverUntil.current)cancelAutoClose();}}
    onPointerLeave={event=>{pointerInside.current=false;if(event.pointerType!=="touch"&&event.buttons===0)scheduleAutoClose();}}>
    <div className="surface-paint" aria-hidden="true">
      <div className="morph-surface" style={surfaceStyle} aria-hidden="true" />
    </div>
    <div className="detail-layer" style={surfaceStyle}
      inert={!visibleDetail} aria-hidden={!visibleDetail}>
      <WindowFrame modules={modules} activeModule={activeModule} onSelect={selectModule} onClose={closePanel} onMore={openMenu} attached={layout.attachment==="window"} attachedAlwaysVisible={layout.alwaysVisible} onAttachedVisibility={()=>void setWindowAlwaysVisible(!layout.alwaysVisible).catch(error=>showNotice(String(error)))}/>
    </div>
    <div className="compact-layer" style={{left:layout.compact.x,top:layout.compact.y}}
      inert={visibleDetail} aria-hidden={visibleDetail}>
      <OrbButton key={activeModule.id} module={activeModule} presentation={presentation} onOpen={openPanel}
        onHoverOpen={()=>{if(!pressed.current&&!nativeDrag.current&&Date.now()>=suppressHoverUntil.current)void openPanel();}}/>
    </div>
    {visibleDetail&&menuOpen&&<div ref={menuRef} className="attachment-menu" role="menu" aria-label={zh?"悬浮窗设置":"Window settings"} data-no-window-drag
      style={{left:layout.detail.x+12,top:layout.detail.y+45,width:layout.detail.width-24}}
      onKeyDown={event=>{
        if(event.key==='Escape'){event.stopPropagation();setMenuOpen(false);return;}
        if(event.key==='ArrowDown'||event.key==='ArrowUp'){
          event.preventDefault();const buttons=Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[]);
          const at=buttons.indexOf(document.activeElement as HTMLButtonElement),delta=event.key==='ArrowDown'?1:-1;
          buttons[(at+delta+buttons.length)%buttons.length]?.focus();
        }
      }}>
      <div className="attachment-menu-title">{zh?'收起形态 · Alt+S 切换':'Compact shape · Alt+S'}</div>
      <div className="density-options">{(['mini','card'] as const).map(value=><button key={value} role="menuitemradio" data-presentation={value}
        aria-checked={readPresentation(activeModule.id,layout.docked?"mini":"card")===value} onClick={()=>void chooseDensity(value)}>
        {zh?{mini:'迷你球',card:'概览卡'}[value]:{mini:'Mini',card:'Card'}[value]}
      </button>)}</div>
    </div>}
    {noticeText&&<div className={!visibleDetail&&presentation==="mini"?"window-notice-sr":"window-notice"} role="status" style={{left:(visibleDetail?layout.detail.x:layout.compact.x)+6,top:(visibleDetail?layout.detail.y+48:layout.compact.y+6),maxWidth:(visibleDetail?layout.detail.width:layout.compact.width)-12}}>{noticeText}</div>}
    <DockFeedback style={{left:visibleDetail?layout.detail.x:layout.compact.x,top:visibleDetail?layout.detail.y:layout.compact.y,
      width:visibleDetail?layout.detail.width:layout.compact.width,height:visibleDetail?layout.detail.height:layout.compact.height}}/>
  </div>;
}
