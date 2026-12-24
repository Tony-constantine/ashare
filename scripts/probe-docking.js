// Opt-in observation of real pointer gestures. It never sends mouse or keyboard input.
(async()=>{
 const invoke=window.__TAURI_INTERNALS__.invoke;const states=[];const started=Date.now();let last='';let targets=[];let nextTargets=0;
 while(Date.now()-started<600_000){
  try{
   const root=document.querySelector('.interaction-zone.is-ready');
   if(root){
    const native=await invoke('get_canvas_probe');const visible=document.querySelector('.is-expanded .app-card,.is-compact .orb-shell');
    const rect=visible?.getBoundingClientRect();
    if(Date.now()>=nextTargets){targets=await invoke('get_snap_targets');nextTargets=Date.now()+1000;}
    const feedback=document.querySelector('.dock-feedback');
    const host=null;
    const state={presentation:root.dataset.presentation,attachment:root.dataset.attachment,hostId:root.dataset.hostId,hostState:host?.state,nativeVisible:native.native?.visible,nativeStyle:native.native?.style,module:root.dataset.module,expanded:root.classList.contains('is-expanded'),bounds:native.bounds,region:native.region,
     phase:feedback?.dataset.phase,edges:feedback?.dataset.edges,selectedText:getSelection()?.toString()??'',
     visible:rect?{x:native.bounds[0]+rect.x*devicePixelRatio,y:native.bounds[1]+rect.y*devicePixelRatio,width:rect.width*devicePixelRatio,height:rect.height*devicePixelRatio}:null};
    const key=JSON.stringify(state);if(key!==last){last=key;states.push({at:Date.now()-started,...state});
     await invoke('report_startup_probe',{text:visible?.innerText??'',url:location.href,metrics:{states,targets}});
    }
   }
  }catch(error){await invoke('report_startup_probe',{text:String(error),url:location.href,metrics:{states,error:String(error)}});}
  await new Promise(resolve=>setTimeout(resolve,80));
 }
})();
