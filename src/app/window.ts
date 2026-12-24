import { invoke } from "@tauri-apps/api/core";
import { currentMonitor, getCurrentWindow, PhysicalPosition } from "@tauri-apps/api/window";
import { centeredBounds, planCanvas, type CanvasLayout, type Rect } from "./geometry";
import type { CardSize } from "./registry";
import {findSnap,placeDocked,planDockLayout,type Dock,type SnapTarget,type SnapResult,resolvePresentation} from "./docking";
import {emitDockFeedback,settleProgress,reducedMotion} from "./dockMotion";
import { readPosition, writePosition,readPresentation,writePresentation,readAlwaysOnTop,writeAlwaysOnTop,type Presentation } from "./settings";

export const COLLAPSED_SIZE: CardSize = { width: 264, height: 166 };
export const DOCKED_SIZE: CardSize = { width: 52, height: 52 };
let canvasSize: CardSize = {width:360,height:460};
let detailSize: CardSize = {width:360,height:300};
let moduleId="codex";
let alwaysVisible=false;
let followConfigured=false;
interface HostIdentity {processId:number;processStartedAt:string;threadId:number;className:string}
interface HostStatus {state:"visible"|"minimized"|"hidden"|"destroyed"|"unknown";target?:SnapTarget;identity?:HostIdentity;error?:string}
let hostIdentity:HostIdentity|undefined;
let hostQuerySequence=0;
let hostState:HostStatus["state"]="visible";
let candidate:Dock|null=null;
export const WINDOW_NOTICE_EVENT="ashare:window-notice";
export const WINDOW_TOPMOST_RECOVERED_EVENT="ashare:topmost-recovered";
function notice(message:string){window.dispatchEvent(new CustomEvent(WINDOW_NOTICE_EVENT,{detail:message}));}
async function queryHost():Promise<HostStatus|undefined>{
 if(dock?.kind!=="window")return;
 const requestedHost=dock.id,epoch=motionEpoch,token=++hostQuerySequence;
 try{
  const result=await invoke<HostStatus>("query_dock_host",{hostId:dock.id,identity:hostIdentity??null});
  if(token!==hostQuerySequence||epoch!==motionEpoch||dock?.kind!=="window"||dock.id!==requestedHost)return;
  hostState=result.state;
  if(result.state==="destroyed"){
   dock=null;hostIdentity=undefined;notice("绑定窗口已关闭 · 已恢复自由悬浮");return result;
  }
  if(result.identity&&!hostIdentity)hostIdentity=result.identity;
  if(result.target&&result.state==="visible")snapTargets=[result.target,...snapTargets.filter(item=>item.id!==result.target!.id)];
  return result;
 }catch{if(token!==hostQuerySequence||epoch!==motionEpoch)return;hostState="unknown";return {state:"unknown"};}
}
export function setWindowModule(id:string):void{moduleId=id;}
function updateWindowPresentation(next:(current:Presentation)=>Presentation):Promise<CanvasLayout|undefined>{
 const requestedModule=moduleId, fallback=dock?"mini":"card";
 // Preference changes share the native layout queue: consecutive shortcuts each
 // read the committed result, and a module switch cannot retarget an older key.
 const operation=queue.then(()=>{
  writePresentation(requestedModule,next(readPresentation(requestedModule,fallback)));
  return requestedModule===moduleId?applyLayout(lastTarget):undefined;
 });
 queue=operation.catch(()=>{});return operation;
}
export function setWindowPresentation(value:Presentation):Promise<CanvasLayout|undefined>{
 return updateWindowPresentation(()=>value);
}
export function cycleWindowPresentation():Promise<CanvasLayout|undefined>{
 return updateWindowPresentation(current=>current==="mini"?"card":"mini");
}
export async function setWindowAlwaysVisible(value:boolean):Promise<void>{alwaysVisible=value;await resizeWindow(lastTarget);}
export async function setFreeAlwaysOnTop(value:boolean):Promise<void>{
 if(!isTauri())return;
 if(dock?.kind==="window"){await resizeWindow(lastTarget);return;}
 await getCurrentWindow().setAlwaysOnTop(value);
}
export async function detachWindow():Promise<void>{
 cancelWindowMotion();dock=null;hostIdentity=undefined;candidate=null;lastTarget=COLLAPSED_SIZE;
 await invoke("configure_dock_follow",{binding:null,restoreTopmost:readAlwaysOnTop()});await resizeWindow(COLLAPSED_SIZE);
 notice("已取消吸附");
}
/** Native Alt+Q already stopped following and revealed the topmost window.
 * Clear JS ownership synchronously before awaiting the serialized layout queue. */
export function recoverWindowFromAttachment():Promise<CanvasLayout|undefined>{
 cancelWindowMotion();hostQuerySequence++;
 dragSequence++;nativeDragging=false;regionSequence++;shapeRegion=null;
 if(regionTimer!==null){window.clearTimeout(regionTimer);regionTimer=null;}
 const presentation=currentLayout?.presentation??readPresentation(moduleId,"mini");
 writePresentation(moduleId,presentation);
 dock=null;hostIdentity=undefined;candidate=null;hostState="visible";followConfigured=false;
 writeAlwaysOnTop(true);window.dispatchEvent(new Event(WINDOW_TOPMOST_RECOVERED_EVENT));
 lastTarget=COLLAPSED_SIZE;
 suppressSnapUntil=Date.now()+900;
 const operation=queue.catch(()=>{}).then(async()=>{
  // Release acknowledges the native rescue fence after older requests drain.
  await invoke("configure_dock_follow",{binding:null,restoreTopmost:true});
  const next=await applyLayout(COLLAPSED_SIZE);
  notice("已取消附着 · 已显示并置顶");
  return next;
 });
 queue=operation.catch(()=>{});return operation;
}
let compactAnchor: Rect | null = null;
let nativeBounds: Rect | null = null;
let lastTarget: CardSize = COLLAPSED_SIZE;
let suppressSnapUntil=0;
let nativeDragging=false;
let dock:Dock|null=null;
let dockRevision=0;
let displayedDockRevision=0;
let regionSequence=0;
let regionTimer:number|null=null;
let shapeRegion:{rect:Rect;until:number}|null=null;
let snapTargets:SnapTarget[]=[];
let motionEpoch=0;
let dragSequence=0;
let currentLayout:CanvasLayout|null=null;
let snapArea:Rect|null=null;
let snapScale=1;
let contextRefreshAt=0;
let refreshing=false;
function feedback(result:SnapResult,phase:"near"|"snapping"|"docked",strength=1):void{
 const attached=result.dock;
 const edges=attached.kind==="screen"?[attached.horizontal,attached.vertical].filter((edge):edge is NonNullable<typeof edge>=>edge!==null):
  [attached.side==="left"?"right":attached.side==="right"?"left":attached.side==="top"?"bottom":"top"];
 emitDockFeedback({phase,edges,kind:attached.kind,strength,title:attached.kind==="window"?snapTargets.find(target=>target.id===attached.id)?.title:undefined,side:attached.kind==="window"?attached.side:attached.horizontal??attached.vertical??undefined});
}
export function cancelWindowMotion():void{motionEpoch++;emitDockFeedback({phase:"idle",edges:[]});}
async function refreshSnapContext():Promise<void>{
 if(refreshing||Date.now()<contextRefreshAt)return;refreshing=true;const epoch=motionEpoch;
 try{
  const [monitor,targets]=await Promise.all([currentMonitor(),invoke<SnapTarget[]>("get_snap_targets")]);
  if(epoch!==motionEpoch||!monitor)return;
  snapArea={...monitor.workArea.position,...monitor.workArea.size};snapScale=monitor.scaleFactor;snapTargets=targets;
  contextRefreshAt=Date.now()+700;
 }catch{/* Screen-only snapping remains available after release. */}finally{refreshing=false;}
}
function previewMagnet():void{
 if(!nativeDragging||!currentLayout||!nativeBounds||!snapArea)return;
 const visible=visibleRect({...currentLayout,bounds:nativeBounds},lastTarget);
 const result=findSnap(visible,snapArea,snapTargets,snapScale,candidate);
 candidate=result?.dock??null;
 if(result){const distance=Math.hypot(result.rect.x-visible.x,result.rect.y-visible.y);feedback(result,"near",Math.max(.35,1-distance/(180*snapScale)));}
 else emitDockFeedback({phase:"dragging",edges:[]});
}
let queue: Promise<unknown> = Promise.resolve();
const listeners=new Set<(layout:CanvasLayout)=>void>();

export function isTauri(): boolean { return "__TAURI_INTERNALS__" in window; }
export function configureWindowCanvas(size:CardSize): void { canvasSize=size; }
export function onWindowLayout(listener:(layout:CanvasLayout)=>void):()=>void {
  listeners.add(listener);return ()=>{listeners.delete(listener);};
}

/** The WebView canvas never changes size when hovering. Only its input region changes. */
export function resizeWindow(target:CardSize):Promise<CanvasLayout|undefined> {
  const operation=queue.then(()=>applyLayout(target));
  queue=operation.catch(()=>{});
  return operation;
}

async function applyLayout(target:CardSize):Promise<CanvasLayout|undefined> {
  if(!isTauri()) return;
  if(nativeDragging)return currentLayout??undefined;
  const win=getCurrentWindow();const operationEpoch=motionEpoch;
  const previousLayout=currentLayout;
  const previousCollapsed=lastTarget.width===COLLAPSED_SIZE.width&&lastTarget.height===COLLAPSED_SIZE.height;
  if(dock?.kind==="window"&&!nativeDragging)await queryHost();
  const [monitor,position,size]=await Promise.all([currentMonitor(),win.outerPosition(),win.outerSize()]);
  if(!monitor||operationEpoch!==motionEpoch)return currentLayout??undefined;
  const scale=monitor.scaleFactor;
  const area={x:monitor.workArea.position.x,y:monitor.workArea.position.y,...monitor.workArea.size};
  const compactDimensions=resolvePresentation(readPresentation(moduleId,dock?"mini":"card"),dock,area,scale);
  const compactSize={width:Math.round(compactDimensions.width*scale),height:Math.round(compactDimensions.height*scale)};
  if(!compactAnchor || !nativeBounds) compactAnchor={...position,...compactSize};
  else compactAnchor={...compactAnchor,x:compactAnchor.x+position.x-nativeBounds.x,y:compactAnchor.y+position.y-nativeBounds.y};
  if(compactAnchor.width!==compactSize.width || compactAnchor.height!==compactSize.height) {
    const previousAnchor=compactAnchor;
    compactAnchor=centeredBounds(compactAnchor,compactSize,area);
    if(dock?.kind==="window")dock={...dock,offset:dock.offset+(dock.side==="left"||dock.side==="right"?compactAnchor.y-previousAnchor.y:compactAnchor.x-previousAnchor.x)};
  }
  compactAnchor=centeredBounds(compactAnchor,compactSize,area);
  const collapsed=target.width===COLLAPSED_SIZE.width && target.height===COLLAPSED_SIZE.height;
  if(!collapsed) detailSize=target;
  if(dock&&!nativeDragging){
    const placed=placeDocked(compactAnchor,dock,area,snapTargets,scale);
    if(placed)compactAnchor=placed;else dock=null;
  }
  const layout=dock?planDockLayout(compactAnchor,canvasSize,detailSize,area,scale,dock,snapTargets):
    planCanvas(compactAnchor,canvasSize,detailSize,area,scale);
  layout.docked=dock!==null;layout.dockRevision=dock?dockRevision:0;
  layout.presentation=compactDimensions.presentation;layout.attachment=dock?.kind??"free";
  layout.hostTitle=dock?.kind==="window"?snapTargets.find(item=>item.id===(dock?.kind==="window"?dock.id:""))?.title:undefined;
  layout.hostId=dock?.kind==="window"?dock.id:undefined;layout.alwaysVisible=alwaysVisible;
  suppressSnapUntil=Date.now()+250;
  if(!nativeDragging&&(position.x!==layout.bounds.x || position.y!==layout.bounds.y || size.width!==layout.bounds.width || size.height!==layout.bounds.height)) {
    if(dock?.kind==="window"&&hostState==="visible"){await invoke("configure_dock_follow",{binding:null,restoreTopmost:false,pause:true});followConfigured=false;}
    await invoke("set_window_bounds",layout.bounds as unknown as Record<string,unknown>);
  }
  if(operationEpoch!==motionEpoch)return currentLayout??undefined;
  nativeBounds=layout.bounds;currentLayout=layout;
  lastTarget=target;
  writePosition(compactAnchor.x,compactAnchor.y);
  for(const listener of listeners) listener(layout);
  const visible=collapsed ? layout.compact : layout.detail;
  const region={x:Math.round(visible.x*scale),y:Math.round(visible.y*scale),
    width:Math.round(visible.width*scale),height:Math.round(visible.height*scale)};
  const regionToken=++regionSequence;
  if(regionTimer!==null){window.clearTimeout(regionTimer);regionTimer=null;}
  const folding=dock!==null&&collapsed&&displayedDockRevision!==dockRevision;
  if(dock)displayedDockRevision=dockRevision;
  const shapeChanged=collapsed&&previousCollapsed&&previousLayout&&previousLayout.presentation!==layout.presentation;
  const retainedShape=collapsed&&previousCollapsed&&shapeRegion&&shapeRegion.until>Date.now()?shapeRegion:null;
  if(folding&&!reducedMotion()){
    shapeRegion=null;
    // Keep painting the existing dock-fold morph before trimming its region.
    await invoke("set_window_region",{x:0,y:0,width:layout.bounds.width,height:layout.bounds.height});
    regionTimer=window.setTimeout(()=>{
      regionTimer=null;if(regionToken===regionSequence)void invoke("set_window_region",region).catch(()=>{});
    },260);
  }else if((shapeChanged||retainedShape)&&previousLayout&&!reducedMotion()){
    // Clip only to the old/new compact union while CSS changes its inset.
    // Rebase the old visible region into the new native canvas and clamp it,
    // so a shape change never exposes the entire transparent WebView.
    const old=retainedShape?.rect??{x:Math.round(previousLayout.compact.x*previousLayout.scale),y:Math.round(previousLayout.compact.y*previousLayout.scale),
      width:Math.round(previousLayout.compact.width*previousLayout.scale),height:Math.round(previousLayout.compact.height*previousLayout.scale)};
    const oldX=position.x-layout.bounds.x+old.x,oldY=position.y-layout.bounds.y+old.y;
    const left=Math.max(0,Math.min(region.x,oldX)),top=Math.max(0,Math.min(region.y,oldY));
    const right=Math.min(layout.bounds.width,Math.max(region.x+region.width,oldX+old.width));
    const bottom=Math.min(layout.bounds.height,Math.max(region.y+region.height,oldY+old.height));
    shapeRegion={rect:{x:left,y:top,width:Math.max(0,right-left),height:Math.max(0,bottom-top)},until:shapeChanged?Date.now()+260:retainedShape!.until};
    await invoke("set_window_region",{...shapeRegion.rect});
    regionTimer=window.setTimeout(()=>{
      regionTimer=null;if(regionToken!==regionSequence)return;
      shapeRegion=null;void invoke("set_window_region",region).catch(()=>{});
    },Math.max(0,shapeRegion.until-Date.now()));
  }else{shapeRegion=null;await invoke("set_window_region",region);}
  if(operationEpoch!==motionEpoch)return currentLayout??undefined;
  const host=dock?.kind==="window"?snapTargets.find(target=>target.id===(dock?.kind==="window"?dock.id:"")):null;
  if(!nativeDragging&&(!host||hostState==="visible"||!followConfigured&&(hostState==="minimized"||hostState==="hidden"))){
   try{await invoke("configure_dock_follow",{binding:host&&dock?.kind==="window"?
    {hostId:host.id,side:dock.side,host,canvas:layout.bounds,visible:region,identity:hostIdentity,alwaysVisible}:null,restoreTopmost:readAlwaysOnTop()});followConfigured=!!host;}
   catch(error){notice("原生跟随未启用："+String(error));throw error;}
  }
  return layout;
}

export async function restoreSavedPosition():Promise<void> {
  if(!isTauri()) return;
  const saved=readPosition();
  if(saved) await getCurrentWindow().setPosition(new PhysicalPosition(saved.x,saved.y));
}

function visibleRect(layout:CanvasLayout,target:CardSize):Rect{
 const local=target.width===COLLAPSED_SIZE.width&&target.height===COLLAPSED_SIZE.height?layout.compact:layout.detail;
 return {x:layout.bounds.x+Math.round(local.x*layout.scale),y:layout.bounds.y+Math.round(local.y*layout.scale),
  width:Math.round(local.width*layout.scale),height:Math.round(local.height*layout.scale)};
}
async function settleWindow():Promise<void>{
 const epoch=motionEpoch;
 await queue;
 if(nativeDragging||epoch!==motionEpoch)return;
 // Read the card where the user actually released it. Re-centering or clipping
 // it first loses gestures that cross a host edge or overshoot a screen edge.
 const win=getCurrentWindow();
 const [monitor,position,size]=await Promise.all([currentMonitor(),win.outerPosition(),win.outerSize()]);
 if(!monitor||nativeDragging||epoch!==motionEpoch)return;
 if(!currentLayout){await resizeWindow(lastTarget);if(!currentLayout)return;}
 const area={...monitor.workArea.position,...monitor.workArea.size};
 snapTargets=await invoke<SnapTarget[]>("get_snap_targets");
 if(nativeDragging||epoch!==motionEpoch)return;
 if(compactAnchor&&nativeBounds)compactAnchor={...compactAnchor,
  x:compactAnchor.x+position.x-nativeBounds.x,y:compactAnchor.y+position.y-nativeBounds.y};
 const fromBounds={...position,...size};
 nativeBounds=fromBounds;currentLayout={...currentLayout,bounds:fromBounds};
 const visible=visibleRect(currentLayout,lastTarget);
 const result=findSnap(visible,area,snapTargets,monitor.scaleFactor,candidate??dock);
 if(!result||!compactAnchor){const wasAttached=dock!==null;dock=null;hostIdentity=undefined;if(wasAttached)lastTarget=COLLAPSED_SIZE;await resizeWindow(lastTarget);emitDockFeedback({phase:"idle",edges:[]});return;}
 const scale=monitor.scaleFactor;
 const density=resolvePresentation(readPresentation(moduleId),result.dock,area,scale);
 const tiny=centeredBounds(result.rect,{width:Math.round(density.width*scale),height:Math.round(density.height*scale)},area);
 let nextDock=result.dock;
 if(nextDock.kind==="window"){
  const host=snapTargets.find(item=>item.id===(nextDock.kind==="window"?nextDock.id:""));
  if(host)nextDock={...nextDock,offset:nextDock.side==="left"||nextDock.side==="right"?tiny.y-host.y:tiny.x-host.x};
 }
 const landedAnchor=placeDocked(tiny,nextDock,area,snapTargets,scale)??tiny;
 const fromAnchor={...compactAnchor};
 // Animate the visible chip's landing, never the final transparent canvas.
 // Its local offset can change by hundreds of pixels when switching edges;
 // interpolating that canvas rebase makes the chip overshoot then jump back.
 // applyLayout commits the final canvas and matching local offsets afterwards.
 const dx=landedAnchor.x-fromAnchor.x,dy=landedAnchor.y-fromAnchor.y;
 const start=performance.now();const duration=reducedMotion()?0:180+Math.min(60,Math.hypot(dx,dy)*.5);
 feedback(result,"snapping");
 while(true){
  if(nativeDragging||epoch!==motionEpoch)return;
  const progress=duration===0?1:Math.min(1,(performance.now()-start)/duration),eased=settleProgress(progress);
  const next={...fromBounds,x:Math.round(fromBounds.x+dx*eased),y:Math.round(fromBounds.y+dy*eased)};
  suppressSnapUntil=Date.now()+250;
  await invoke("set_window_bounds",next as unknown as Record<string,unknown>);
  if(epoch!==motionEpoch)return;
  nativeBounds=next;currentLayout={...currentLayout,bounds:next};
  compactAnchor={...fromAnchor,x:fromAnchor.x+next.x-fromBounds.x,y:fromAnchor.y+next.y-fromBounds.y};
  if(progress>=1)break;
  await new Promise<void>(resolve=>window.requestAnimationFrame(()=>resolve()));
 }
 if(dock?.kind!=="window"||nextDock.kind!=="window"||dock.id!==nextDock.id)hostIdentity=undefined;
 dock=nextDock;dockRevision++;candidate=null;
 if(dock.kind==="window"){
  const status=await queryHost();
  if(!status||status.state==="unknown"||status.state==="destroyed")throw Error("无法确认目标窗口身份，请重新吸附");
 }
 compactAnchor=landedAnchor;
 // A successful drop always folds to the attached strip, even when dragged from
 // the expanded panel. Hovering or clicking afterwards opens the normal panel.
 lastTarget=COLLAPSED_SIZE;
 await resizeWindow(COLLAPSED_SIZE);
 if(epoch===motionEpoch&&dock)feedback({dock,rect:compactAnchor},"docked");
}
export async function installEdgeSnap():Promise<(()=>void)|null> {
 if(!isTauri())return null;
 let stopped=false,following=false;
 const win=getCurrentWindow();
 const offError=typeof win.listen==="function"?await win.listen<string>("app://dock-follow-error",event=>notice("原生跟随异常："+event.payload)):()=>{};
 const unlisten=await win.onMoved(({payload:position})=>{
  if((Date.now()<suppressSnapUntil&&!nativeDragging)||!compactAnchor||!nativeBounds)return;
  compactAnchor={...compactAnchor,x:compactAnchor.x+position.x-nativeBounds.x,y:compactAnchor.y+position.y-nativeBounds.y};
  nativeBounds={...nativeBounds,...position};
  // Native following changes only position; it must not restart magnetic landing.
  if(dock?.kind==="window"&&!nativeDragging)return;
  writePosition(compactAnchor.x,compactAnchor.y);
  previewMagnet();
  // Position/layer notifications are observations, not user authorization to
  // bind. Only startNativeDrag commits a candidate after physical release.
 });
 const follow=window.setInterval(async()=>{
  if(stopped||following||nativeDragging||dock?.kind!=="window")return;
  following=true;const epoch=motionEpoch;
  try{
   const wasState=hostState;
   const before=dock?.kind==="window"?snapTargets.find(item=>item.id===(dock?.kind==="window"?dock.id:"")):undefined;
   const status=await queryHost();
   if(stopped||nativeDragging||epoch!==motionEpoch)return;
   if(status?.state==="destroyed"){lastTarget=COLLAPSED_SIZE;await resizeWindow(lastTarget);return;}
   if(status?.state!=="visible")return;
   // Ordinary motion belongs to the native 8ms follower. Only display scaling
   // needs a WebView layout update; re-positioning here would fight the follower.
   const monitor=await currentMonitor();
   if(wasState!=="visible"||before&&status.target&&(before.width!==status.target.width||before.height!==status.target.height)||monitor&&currentLayout&&monitor.scaleFactor!==currentLayout.scale)await resizeWindow(lastTarget);
   if(compactAnchor)writePosition(compactAnchor.x,compactAnchor.y);
  }catch{/* A closing host or transient Windows failure must not interrupt dragging. */}
  finally{following=false;}
 },500);
 return ()=>{stopped=true;motionEpoch++;window.clearInterval(follow);unlisten();offError();if(regionTimer!==null)window.clearTimeout(regionTimer);void invoke("configure_dock_follow",{binding:null}).catch(()=>{});};
}

export interface NativePointerState {pressed:boolean;inside:boolean}
export async function readPointerState():Promise<NativePointerState|undefined>{
  if(!isTauri())return;
  return (await invoke<NativePointerState|null>("get_pointer_state"))??undefined;
}
export async function startNativeDrag(anchor?:{x:number;y:number}):Promise<NativePointerState|undefined> {
  if(!isTauri())return;
  regionSequence++;shapeRegion=null;if(regionTimer!==null){window.clearTimeout(regionTimer);regionTimer=null;}
  cancelWindowMotion();const committedDock=dock;const committedIdentity=hostIdentity;const dragId=++dragSequence;nativeDragging=true;suppressSnapUntil=0;contextRefreshAt=0;candidate=dock;
  emitDockFeedback({phase:"dragging",edges:[]});void refreshSnapContext();
  const contextTimer=window.setInterval(()=>{void refreshSnapContext();},350);
  try {
    await queue;
    if(dragId!==dragSequence)return;
    await invoke("configure_dock_follow",{binding:null,restoreTopmost:readAlwaysOnTop(),pause:true});followConfigured=false;
    // While the pointer is held, the existing canvas can paint a readable
    // candidate label outside a 52px mini. Release restores the actual region.
    if(currentLayout)await invoke("set_window_region",{x:0,y:0,width:currentLayout.bounds.width,height:currentLayout.bounds.height});
    if(anchor)await invoke("drag_window",{anchorX:anchor.x,anchorY:anchor.y});
    else await getCurrentWindow().startDragging();
    // startDragging only posts WM_NCLBUTTONDOWN; its promise is not a release signal.
    let pointer=await readPointerState();
    while(pointer?.pressed&&dragId===dragSequence){
      await new Promise(resolve=>window.setTimeout(resolve,80));
      pointer=await readPointerState();
      void refreshSnapContext();previewMagnet();
    }
    if(dragId!==dragSequence)return pointer;
    nativeDragging=false;
    await settleWindow();
    return await readPointerState();
  } catch(error){
    if(dragId===dragSequence){
      nativeDragging=false;candidate=null;emitDockFeedback({phase:"idle",edges:[]});
      dock=committedDock;hostIdentity=committedIdentity;await resizeWindow(lastTarget);notice("拖动未完成，已保留原绑定");
    }
    throw error;
  } finally {window.clearInterval(contextTimer);if(dragId===dragSequence)nativeDragging=false;}
}
