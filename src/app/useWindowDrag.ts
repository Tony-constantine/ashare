import {useEffect, useRef, type MouseEvent, type PointerEvent} from "react";
import {cancelWindowMotion,startNativeDrag, type NativePointerState} from "./window";

/** The panel can become inert or lose a physical release while its DOM remains mounted. */
export const CANCEL_PANEL_GESTURE = "ashare:cancel-panel-gesture";
export function cancelPanelGesture() {
 window.dispatchEvent(new Event(CANCEL_PANEL_GESTURE));
}

/** One gesture owner for both mounted layers, including text, charts and buttons. */
export function useWindowDrag(onPress:()=>void,onStart:()=>void,onEnd:(pointer?:NativePointerState)=>void){
 const callbacks=useRef({onPress,onStart,onEnd});callbacks.current={onPress,onStart,onEnd};
 const gesture=useRef<{id:number;x:number;y:number;dragged:boolean}|null>(null);
 const blockClickUntil=useRef(0);
 useEffect(()=>{
  const move=(event:globalThis.PointerEvent)=>{
   const current=gesture.current;
   if(!current||current.id!==event.pointerId||current.dragged||!(event.buttons&1))return;
   if(Math.hypot(event.clientX-current.x,event.clientY-current.y)<5)return;
   current.dragged=true;blockClickUntil.current=Number.POSITIVE_INFINITY;
   callbacks.current.onStart();
   const finish=(pointer?:NativePointerState)=>{
    if(gesture.current!==current)return;
    gesture.current=null;blockClickUntil.current=Date.now()+350;callbacks.current.onEnd(pointer);
   };
   void startNativeDrag({x:current.x,y:current.y}).then(finish,()=>finish());
  };
  const release=()=>{if(!gesture.current?.dragged)gesture.current=null;};
  window.addEventListener("pointermove",move,true);
  window.addEventListener("pointerup",release,true);window.addEventListener("pointercancel",release,true);
  return ()=>{window.removeEventListener("pointermove",move,true);window.removeEventListener("pointerup",release,true);window.removeEventListener("pointercancel",release,true);};
 },[]);
 return {
  onPointerDownCapture:(event:PointerEvent<HTMLDivElement>)=>{
   if(event.button!==0||event.isPrimary===false)return;
   if(gesture.current?.dragged)callbacks.current.onEnd({pressed:true,inside:true});
   gesture.current=null;
   blockClickUntil.current=0;
   // Stop a previous snap even if this new press belongs to a panel control.
   callbacks.current.onPress();cancelWindowMotion();
   const target=event.target instanceof Element?event.target:null;
   if(target?.closest('input,textarea,select,[contenteditable="true"],[data-no-window-drag]'))return;
   event.preventDefault();
   gesture.current={id:event.pointerId,x:event.clientX,y:event.clientY,dragged:false};
  },
  onClickCapture:(event:MouseEvent<HTMLDivElement>)=>{
   if(Date.now()<blockClickUntil.current){event.preventDefault();event.stopPropagation();}
  },
 };
}
