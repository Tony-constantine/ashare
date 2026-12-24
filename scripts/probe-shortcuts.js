// Opt-in observation of real OS hotkeys; this script does not simulate keyboard input.
(async()=>{
 const invoke=window.__TAURI_INTERNALS__.invoke;
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const states=[];let last="";const started=Date.now();let testHost=null,lastHostQuery=0;
 while(Date.now()-started<600_000){
  const root=document.querySelector('.interaction-zone.is-ready');
  if(root){
   const status=await invoke('get_shortcut_status');const canvas=await invoke('get_canvas_probe');
   if(Date.now()-lastHostQuery>1000){
    const targets=await invoke('get_snap_targets');
    testHost=targets.find(target=>/无标题.*(?:Notepad|记事本)|Untitled.*Notepad/.test(target.title??''))??null;
    lastHostQuery=Date.now();
   }
   const state={...status,module:root.dataset.module,expanded:root.classList.contains('is-expanded'),
    presentation:root.dataset.presentation,attachment:root.dataset.attachment,hostId:root.dataset.hostId,
    bounds:canvas.bounds,region:canvas.region,nativeVisible:canvas.native?.visible,nativeTopmost:canvas.native?.topmost,testHost,
    noticePresent:!!document.querySelector('.window-notice,.window-notice-sr'),
    miniStatusDots:document.querySelectorAll('.dock-data-dot,.dock-data-status').length,
    quotaHealth:document.querySelector('.is-compact .dock-mini-quota,.is-compact .quota-ring')?.dataset.health,feedback:document.querySelector('.dock-feedback')?.dataset.phase,
    header:document.querySelector('.app-header').getBoundingClientRect().toJSON()};
   const signature=JSON.stringify(state);
   if(signature!==last){last=signature;states.push({at:Date.now()-started,...state});
    await invoke('report_startup_probe',{text:document.querySelector('.is-expanded .app-card,.is-compact .app-orb')?.innerText??'',url:location.href,metrics:{states}});
   }
  }
  await wait(150);
 }
})();
