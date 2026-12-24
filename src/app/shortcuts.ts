import {listen} from "@tauri-apps/api/event";

export async function installShortcutEvents(
  cycle:()=>void,
  visibility:(visible:boolean)=>void,
  cycleStock?:()=>void,
  cyclePresentation?:()=>void,
  recoverAttached?:()=>void,
):Promise<()=>void>{
  if(!("__TAURI_INTERNALS__" in window))return ()=>{};
  const disposers:Array<()=>void>=[];
  try{
    disposers.push(await listen("app://cycle-module",cycle));
    disposers.push(await listen<boolean>("app://visibility",event=>visibility(event.payload)));
    if(cycleStock)disposers.push(await listen("app://cycle-stock",cycleStock));
    if(cyclePresentation)disposers.push(await listen("app://cycle-presentation",cyclePresentation));
    if(recoverAttached)disposers.push(await listen("app://recover-detached",recoverAttached));
    return ()=>{for(const stop of disposers)stop();};
  }catch(error){for(const stop of disposers)stop();throw error;}
}
