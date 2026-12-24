import {useEffect,useSyncExternalStore} from "react";

/** UI selection only: quote polling and the watchlist retain their own state. */
export function createStockSelection(){
 let keys:readonly string[]=[];
 let selected:string|null=null;
 const listeners=new Set<()=>void>();
 const select=(next:string|null)=>{
  if(selected===next)return;
  selected=next;for(const listener of listeners)listener();
 };
 return {
  subscribe:(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};},
  getSnapshot:()=>selected,
  setItems:(items:readonly string[])=>{
   keys=[...new Set(items)];
   if(selected===null||!keys.includes(selected))select(keys[0]??null);
  },
  cycle:()=>{if(keys.length>1)select(keys[(keys.indexOf(selected??"")+1)%keys.length]);},
 };
}
const selection=createStockSelection();
export const cycleDisplayedStock=selection.cycle;
export function useSelectedStockKey(keys:readonly string[]):string|null{
 const selected=useSyncExternalStore(selection.subscribe,selection.getSnapshot,selection.getSnapshot);
 // Synchronize after commit. Refreshed quotes never reset a retained stock ID.
 useEffect(()=>{selection.setItems(keys);});
 return selected!==null&&keys.includes(selected)?selected:keys[0]??null;
}
