export type DockPhase="idle"|"dragging"|"near"|"snapping"|"docked";
export interface DockFeedbackState {phase:DockPhase;edges:string[];kind?:"screen"|"window";strength?:number;title?:string;side?:"left"|"right"|"top"|"bottom"}
export const DOCK_FEEDBACK_EVENT="ashare:dock-feedback";
export function emitDockFeedback(state:DockFeedbackState):void{
 window.dispatchEvent(new CustomEvent(DOCK_FEEDBACK_EVENT,{detail:state}));
}
/** Critically damped: fast attraction, soft landing, no overshoot beyond screen edges. */
export function settleProgress(t:number):number{
 const progress=Math.max(0,Math.min(1,t));
 return (1-(1+8*progress)*Math.exp(-8*progress))/(1-9*Math.exp(-8));
}
export function reducedMotion():boolean{return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false;}

export function dockCaption(state:DockFeedbackState,language:"zh"|"en"):string{
 const zh=language==="zh";
 const side=state.side?(zh?{left:"左侧",right:"右侧",top:"上侧",bottom:"下侧"}[state.side]:state.side):"";
 if(state.phase==="near"||state.phase==="snapping"){
  if(state.kind==="screen")return zh?`贴靠屏幕${side}`:`Dock to screen ${side}`;
  return zh?`松开以吸附 ${state.title??"窗口"} · ${side}`:`Release to attach ${state.title??"window"} · ${side}`;
 }
 if(state.phase==="docked")return state.kind==="screen"?(zh?"已贴靠屏幕":"Docked to screen"):(zh?`已绑定 ${state.title??"窗口"}`:`Attached to ${state.title??"window"}`);
 return "";
}
