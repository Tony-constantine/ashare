// Opt-in native WebView regression probe; never runs during normal startup.
(async()=>{
  const invoke=window.__TAURI_INTERNALS__.invoke;
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const errors=[];const states=[];const samples=[];
  try {
    await wait(1800);
    const root=document.querySelector('.interaction-zone');
    const compact=document.querySelector('.app-orb');
    const detail=document.querySelector('.app-card');
    const surface=document.querySelector('.morph-surface');
    const pulse=(node,type,relatedTarget)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'mouse',relatedTarget}));
    const state=async phase=>{
      const probe=await invoke('get_canvas_probe');
      states.push({phase,...probe});
      if(probe.native?.minimized)throw Error(phase+': native window is minimized');
      if(probe.native?.client.some((n,i)=>n!==[innerWidth,innerHeight][i]*devicePixelRatio))throw Error(phase+': WebView and client bounds differ');
    };
    // Normalize any real pointer hover that happened during startup.
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
    await wait(1400);
    let recording=true;
    const frame=at=>{
      if(!recording)return;
      const style=getComputedStyle(surface);
      samples.push({at,clip:style.clipPath,w:innerWidth,h:innerHeight,
        opacityTotal:Number(getComputedStyle(document.querySelector('.compact-layer')).opacity)+Number(getComputedStyle(document.querySelector('.detail-layer')).opacity)});
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    await state('compact');
    for(let cycle=0;cycle<3;cycle++) {
      pulse(compact,'pointerover',document.body);
      await wait(650);
      if(!root.classList.contains('is-expanded'))throw Error('Hover did not expand');
      await state('expanded-'+cycle);
      pulse(detail,'pointerout',document.body);
      await wait(900);
      if(!root.classList.contains('is-compact'))throw Error('Pointer leave did not collapse');
      await state('compact-'+cycle);
      if(document.querySelector('.app-orb')!==compact || document.querySelector('.app-card')!==detail)throw Error('Content was remounted');
    }
    pulse(compact,'pointerover',document.body);await wait(650);
    const initialHeader=document.querySelector('.app-header').getBoundingClientRect();
    for(let cycle=0;cycle<6;cycle++) {
      for(const label of ['自选行情','Codex 额度']) {
        document.querySelector('.module-tab[aria-label="'+label+'"]').click();
        await wait(200);
        await state('tab-'+label+'-'+cycle);
        const card=document.querySelector('.app-card').getBoundingClientRect();
        const header=document.querySelector('.app-header').getBoundingClientRect();
        if(card.width!==360||card.height!==300)throw Error('Expanded size is not fixed');
        if(header.x!==initialHeader.x||header.y!==initialHeader.y)throw Error('Module switch moved the header');
        if(label==='Codex 额度'){
          const body=document.querySelector('.codex-body');
          const footer=body.querySelector('.card-footer').getBoundingClientRect();
          const balance=body.querySelector('.balance-row').getBoundingClientRect();
          if(footer.top<balance.bottom||footer.bottom>card.bottom-8)throw Error('Codex details overlap or are clipped');
          if(footer.top-balance.bottom>50)throw Error('Codex center still has excessive empty space');
        }
        const probe=states[states.length-1];const r=probe.region;
        if(!root.classList.contains('is-expanded'))throw Error('Switch collapsed panel');
        if(Math.abs(card.x*devicePixelRatio-r[0])>1 || Math.abs(card.y*devicePixelRatio-r[1])>1 || Math.abs(card.height*devicePixelRatio-r[3])>1)throw Error('Native region clips switched panel');
      }
    }
    // Verify list overflow with temporary presentation-only rows, not watchlist changes.
    document.querySelector('.module-tab[aria-label="自选行情"]').click();await wait(250);
    const list=document.querySelector('.stock-list');const template=list.querySelector('.stock-row');
    let scrolling;
    if(template){
      const clones=Array.from({length:8},()=>template.cloneNode(true));list.append(...clones);
      // Entry stagger and the one-shot refresh scale change painted bounds only.
      // Check geometry once finite presentation animations have settled.
      const finiteAnimations=document.querySelector('.stocks-body').getAnimations({subtree:true})
        .filter(animation=>Number.isFinite(animation.effect?.getComputedTiming().endTime));
      await Promise.all(finiteAnimations.map(animation=>animation.finished.catch(()=>{})));
      await wait(50);
      if(list.clientHeight!==144||list.scrollHeight<=list.clientHeight)throw Error('Stock list does not show two full rows: '+list.clientHeight+'px');
      if(template.offsetHeight!==72)throw Error('Stock card layout height changed: '+template.offsetHeight+'px');
      const rows=Array.from(list.querySelectorAll('.stock-row'));
      const viewport=list.getBoundingClientRect();
      const fullyVisible=rows.filter(row=>{const rect=row.getBoundingClientRect();return rect.top>=viewport.top&&rect.bottom<=viewport.bottom;}).length;
      if(fullyVisible!==2)throw Error('Stock list does not show exactly two rows');
      const footerBefore=document.querySelector('.stock-footer').getBoundingClientRect().y;
      list.scrollTop=list.scrollHeight;
      if(list.scrollTop<=0||document.querySelector('.stock-footer').getBoundingClientRect().y!==footerBefore)throw Error('Scrolling moved the frame');
      scrolling={visibleRows:fullyVisible,rowHeight:template.offsetHeight,listHeight:list.clientHeight,scrollTop:list.scrollTop};
      clones.forEach(node=>node.remove());list.scrollTop=0;
    }
    recording=false;
    const original=JSON.stringify(states[0].bounds);
    if(states.some(state=>JSON.stringify(state.bounds)!==original))throw Error('Native canvas moved/resized during transition');
    const closed=states.filter(state=>state.phase.startsWith('compact'));
    if(closed.some(state=>JSON.stringify(state.region)!==JSON.stringify(closed[0].region)))throw Error('Compact region drifted');
    if(states.some(state=>state.outsideHit))throw Error('Transparent area intercepts pointer');
    if(samples.some(sample=>sample.opacityTotal<0.98))throw Error('Both content layers faded to blank');
    const gaps=samples.slice(1).map((sample,index)=>sample.at-samples[index].at).sort((a,b)=>a-b);
    await invoke('report_startup_probe',{text:compact.innerText,url:location.href,metrics:{passed:true,scrolling,states,frames:samples.length,p95FrameMs:gaps[Math.floor(gaps.length*.95)],maxFrameMs:gaps[gaps.length-1],samples}});
  }catch(error){
    errors.push(String(error));
    await invoke('report_startup_probe',{text:'transition probe failed',url:location.href,metrics:{passed:false,errors,states}});
  }
})();
