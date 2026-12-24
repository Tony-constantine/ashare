import {useEffect,useRef,useState,type CSSProperties} from "react";
import {DOCK_FEEDBACK_EVENT,dockCaption,type DockFeedbackState} from "./dockMotion";
import {useGlobal} from "./GlobalContext";
export default function DockFeedback({style}:{style:CSSProperties}){
 const {language}=useGlobal();const [state,setState]=useState<DockFeedbackState>({phase:"idle",edges:[]});
 const node=useRef<HTMLDivElement>(null);const signature=useRef('');
 useEffect(()=>{
  let timer:number|undefined;let phase:DockFeedbackState["phase"]="idle";
  const update=(event:Event)=>{
   const next=(event as CustomEvent<DockFeedbackState>).detail;
   node.current?.style.setProperty('--dock-strength',String(next.strength??1));
   const key=next.phase+next.edges.join(',')+next.kind+next.title+next.side;if(key===signature.current)return;
   signature.current=key;phase=next.phase;window.clearTimeout(timer);setState(next);
   if(next.phase==="docked")timer=window.setTimeout(()=>{signature.current='';phase='idle';setState({phase:"idle",edges:[]});},900);
  };
  const release=()=>{
   if(phase!=="near"&&phase!=="dragging")return;
   window.clearTimeout(timer);signature.current='';phase='idle';setState({phase:"idle",edges:[]});
  };
  window.addEventListener(DOCK_FEEDBACK_EVENT,update);
  window.addEventListener('pointerup',release,true);window.addEventListener('pointercancel',release,true);
  return ()=>{window.clearTimeout(timer);window.removeEventListener(DOCK_FEEDBACK_EVENT,update);window.removeEventListener('pointerup',release,true);window.removeEventListener('pointercancel',release,true);};
 },[]);
 const caption=dockCaption(state,language);
 return <div ref={node} className="dock-feedback" style={style} data-phase={state.phase} data-edges={state.edges.join(' ')}>
  <span className="dock-outline" aria-hidden="true"/>
  {['left','right','top','bottom'].map(edge=><span key={edge} className={`dock-edge dock-edge-${edge}`} aria-hidden="true"/>)}
  <span className="dock-caption" role="status" aria-live="polite">{caption}</span>
 </div>;
}
