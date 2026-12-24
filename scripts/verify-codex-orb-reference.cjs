// Uses real React components and CSS; native data/window operations are not mocked into product code.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const output=path.resolve(process.env.VALIDATION_OUTPUT || '文档/验证记录/2026-11-11-Codex球参考对齐');
fs.mkdirSync(output,{recursive:true});
const baseline=process.env.CAPTURE_BASELINE==='1';
const base=process.env.FRONTEND_URL || 'http://127.0.0.1:5173';
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 const checks=[];
 try {
  const context=await browser.newContext({viewport:{width:900,height:700},reducedMotion:'reduce'});
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   const OriginalDate=Date; const fixed=Date.parse('2026-11-11T04:15:00Z');
   window.Date=class extends OriginalDate {constructor(...args){if(args.length)super(...args);else super(fixed);}static now(){return fixed;}};
   Math.random=()=>.3;
   localStorage.setItem('ashare-codex:active-module:v1','codex');
  });
  await page.goto(`${base}/?remaining=75`);await page.waitForTimeout(300);
  async function unchanged(name,locator){
   const buffer=await locator.screenshot();const before=path.join(output,`${name}-改造前.png`);
   if(baseline){fs.writeFileSync(before,buffer);return;}
   fs.writeFileSync(path.join(output,`${name}-改造后.png`),buffer);
   assert.ok(buffer.equals(fs.readFileSync(before)),`${name} pixels changed outside mini scope`);
   checks.push({unchanged:name,pixelIdentical:true});
  }
  await unchanged('概览卡-Codex',page.locator('.app-orb'));
  await page.locator('.app-orb').hover();await page.waitForTimeout(400);
  await unchanged('展开面板-Codex',page.locator('.app-card'));
  await page.getByRole('button',{name:'自选行情',exact:true}).click();await page.waitForTimeout(100);
  await unchanged('展开面板-股票',page.locator('.app-card'));
  await page.keyboard.press('Escape');await page.waitForTimeout(350);
  await unchanged('概览卡-股票',page.locator('.app-orb'));

  await page.evaluate(async()=>{
   const rm=await import('/node_modules/.vite/deps/react.js');const React=rm.default??rm;
   const cm=await import('/node_modules/.vite/deps/react-dom_client.js');const {createRoot}=cm.default??cm;
   const {default:DockedMetric}=await import('/src/app/DockedMetric.tsx');
   const host=document.createElement('div');host.id='mini-stage';
   host.style.cssText='position:absolute;left:420px;top:20px;width:160px;height:160px;padding:35px;background:#101a2c;';document.body.append(host);
   const root=createRoot(host);
   window.paintMini=(moduleId,metric,expanded=false)=>root.render(React.createElement('div',{'data-module':moduleId,className:`interaction-zone is-ready density-mini ${expanded?'is-expanded':'is-compact'}`,style:{width:100,height:100}},
    React.createElement('div',{className:'morph-surface','aria-hidden':'true',style:{left:0,top:0,width:100,height:100,'--clip-top':'0px','--clip-right':'48px','--clip-bottom':'48px','--clip-left':'0px'}}),
    React.createElement('div',{className:'compact-layer'},React.createElement('main',{className:'orb-shell is-dock-chip density-mini'},React.createElement('button',{className:'app-orb is-dock-chip density-mini','aria-label':'迷你球测试'},React.createElement(DockedMetric,{moduleId,metric}))))));
  });
  const quota=(percent,weekly='100%',label='Codex 额度')=>({value:'',tier:'blue',label,ring:{percent,label:'5小时'},rows:[{name:'一周剩余',value:weekly}]});
  const stock=(pct,name='特变电工',value='18.91')=>({value:'',tier:'blue',label:'自选行情',rows:[{name,value,change:`${pct>=0?'+':''}${pct.toFixed(2)}%`,changePct:pct,tier:pct>0?'up':pct<0?'down':'flat'}]});
  async function render(module,metric,expanded=false){await page.evaluate(([m,v,e])=>window.paintMini(m,v,e),[module,metric,expanded]);await page.waitForTimeout(50);}
  async function fit(selector){return page.locator(`#mini-stage ${selector}`).evaluate(el=>{
   const box=el.getBoundingClientRect();return {width:el.offsetWidth,height:el.offsetHeight,scroll:el.scrollWidth,client:el.clientWidth,bounds:{left:box.left,right:box.right,top:box.top,bottom:box.bottom},color:getComputedStyle(el).color,background:getComputedStyle(el).backgroundColor};
  });}
  await render('codex',quota(100,'86%'));
  const textGeometry=await page.locator('#mini-stage .app-orb').evaluate(el=>{
   const parent=el.getBoundingClientRect();return ['.quota-ring-value','.dock-mini-week'].map(selector=>{
    const node=el.querySelector(selector),r=node.getBoundingClientRect(),s=getComputedStyle(node);
    return {selector,left:r.left-parent.left,top:r.top-parent.top,width:r.width,height:r.height,font:s.font,color:s.color,text:node.textContent};
   });
  });
  const textBaseline=path.join(output,'文字排版-改造前.json');
  if(baseline)fs.writeFileSync(textBaseline,JSON.stringify(textGeometry));
  else{assert.deepEqual(textGeometry,JSON.parse(fs.readFileSync(textBaseline,'utf8')));checks.push({textUnchanged:true,textGeometry});}
  // Text boxes can include the newly wider arc behind them. Compare computed
  // text metrics/position above; keep crops for visual inspection only.
  for(const [name,selector] of [['Codex-主数字','.quota-ring-value'],['Codex-周标签','.dock-mini-week']]){
   await page.locator(`#mini-stage ${selector}`).screenshot({path:path.join(output,`${name}-${baseline?'改造前':'改造后'}.png`)});
  }
  await render('stocks',stock(2.16));
  await unchanged('股票-迷你球',page.locator('#mini-stage .app-orb'));
  if(baseline){console.log('Captured baseline: four views, mini text and stock');return;}
  for(const [percent,band] of [[0,'red'],[24,'red'],[25,'amber'],[50,'cyan'],[75,'ocean'],[100,'ocean']]){
   await render('codex',quota(percent));
   assert.equal(await page.locator('#mini-stage [role="progressbar"]').getAttribute('aria-valuenow'),String(percent));
   assert.equal(await page.locator('#mini-stage .quota-ring').getAttribute('data-band'),band);
   const week=await fit('.dock-mini-week'),area=await fit('.dock-mini-quota');
   assert.ok(week.width<=40&&week.scroll<=week.client);assert.deepEqual([area.width,area.height],[40,40]);
   assert.ok(await page.locator('#mini-stage .dock-mini-week-copy').evaluate(el=>el.scrollWidth<=el.clientWidth),'Weekly value must remain complete');
   assert.equal(await page.locator('#mini-stage .dock-mini-week').evaluate(el=>getComputedStyle(el,'::before').content),'""');
   if(percent>0)assert.equal(await page.locator('#mini-stage .ring-tip-halo').count(),1);
   else assert.equal(await page.locator('#mini-stage .ring-tip-halo').count(),0);
   const ring=await page.locator('#mini-stage .ring-prog').first().evaluate(el=>({r:Number(el.getAttribute('r')),stroke:Number(getComputedStyle(el).strokeWidth.replace('px','')),offset:Number(el.getAttribute('stroke-dashoffset'))}));
   assert.equal(ring.r,21.84);assert.equal(ring.stroke,3.64);
   assert.ok(Math.abs(ring.offset-2*Math.PI*21.84*(1-percent/100))<.001);
   if(percent>0){assert.equal(await page.locator('#mini-stage .ring-tip-core').evaluate(el=>getComputedStyle(el).opacity),'1');}
   checks.push({percent,band,week,area});
  }
  await render('codex',quota(75,'100%','Codex quota'));
  const english=await fit('.dock-mini-week');assert.ok(english.width<=40&&english.scroll<=english.client);
  assert.ok(await page.locator('#mini-stage .dock-mini-week-copy').evaluate(el=>el.scrollWidth<=el.clientWidth),'English weekly 100% must remain complete');checks.push({englishWeek:english});
  await render('codex',quota(75));
  const button=page.locator('#mini-stage .app-orb');await button.focus();
  assert.equal(await page.locator('#mini-stage .ring-tip-halo').evaluate(el=>getComputedStyle(el).opacity),'0.9');
  const shadow=await page.locator('#mini-stage .morph-surface').evaluate(el=>getComputedStyle(el).filter);
  assert.equal(shadow,'none');
  assert.equal(await button.evaluate(el=>getComputedStyle(el.querySelector('.quota-ring')).boxShadow),'none');
  await button.evaluate(el=>el.blur());
  for(const [theme,bg] of [['深色','#101a2c'],['浅色','#eef4fd']]){
   await page.locator('#mini-stage').evaluate((el,color)=>el.style.backgroundColor=color,bg);
   await page.locator('#mini-stage').screenshot({path:path.join(output,`Codex-瓷质球-${theme}.png`)});
  }
  await render('codex',quota(100,'86%'));
  await page.locator('#mini-stage .app-orb').screenshot({path:path.join(output,'Codex-100%-实际52px.png')});
  await render('codex',quota(75),true);
  assert.equal(await page.locator('#mini-stage .morph-surface').evaluate(el=>getComputedStyle(el).filter),'none');
  assert.equal(await page.locator('#mini-stage .ring-tip-halo').evaluate(el=>getComputedStyle(el).display),'none');
  await render('codex',quota(75));await button.focus();
  const reduced=await page.locator('#mini-stage').evaluate(el=>Array.from(el.querySelectorAll('*')).map(n=>({animation:getComputedStyle(n).animationName,transition:getComputedStyle(n).transitionProperty})).filter(s=>s.animation!=='none'||s.transition!=='none'));
  assert.deepEqual(reduced,[]);checks.push({reduced:true,expandedMiniEnhancementsDisabled:true,shadow});
  for(const pct of [10,-10,0,100]){
   await render('stocks',stock(pct,'非常长的股票名称股份公司','1692.56'));
   const pill=await fit('.dock-mini-change-pill'),content=await fit('.dock-mini-stock');
   assert.ok(pill.width<=40&&pill.bounds.left>=content.bounds.left&&pill.bounds.right<=content.bounds.right);
   assert.ok(pill.bounds.bottom<=content.bounds.bottom);
   if(pct>0)assert.equal(pill.color,'rgb(212, 67, 59)');if(pct<0)assert.equal(pill.color,'rgb(28, 154, 102)');
   checks.push({stockPct:pct,pill});
   if(pct===10||pct===-10)await page.locator('#mini-stage').screenshot({path:path.join(output,`股票-${pct>0?'上涨':'下跌'}胶囊.png`)});
  }
  // Normal motion remains enabled, in the same real components and style scope.
  await page.emulateMedia({reducedMotion:'no-preference'});
  await render('codex',quota(24));await page.waitForTimeout(800);
  const motion=await page.locator('#mini-stage').evaluate(el=>({shimmer:getComputedStyle(el.querySelector('.ring-prog')).animationName,glow:getComputedStyle(el.querySelector('.ring-glow')).animationName}));
  assert.deepEqual(motion,{shimmer:'quota-shimmer',glow:'quota-glow'});checks.push({motion});
  await page.locator('#mini-stage .app-orb').hover();await page.waitForTimeout(380);
  await page.locator('#mini-stage .app-orb').evaluate(el=>el.blur());
  assert.equal(await page.locator('#mini-stage .quota-ring').evaluate(el=>getComputedStyle(el).boxShadow),'none');
  await page.locator('#mini-stage').screenshot({path:path.join(output,'Codex-悬停末端光点.png')});
  await page.locator('#mini-stage').evaluate(el=>{
   const surface=el.querySelector('.morph-surface');surface.style.width='360px';surface.style.height='300px';
   surface.style.setProperty('--clip-left','32px');surface.style.setProperty('--clip-top','24px');
   surface.style.setProperty('--clip-right','276px');surface.style.setProperty('--clip-bottom','224px');
   el.querySelector('.compact-layer').style.cssText='left:32px;top:24px';
  });
  const lighting=await page.locator('#mini-stage .morph-surface').evaluate(el=>({left:getComputedStyle(el,'::before').left,top:getComputedStyle(el,'::before').top,width:getComputedStyle(el,'::before').width,height:getComputedStyle(el,'::before').height,position:getComputedStyle(el).backgroundPosition}));
  assert.deepEqual([lighting.left,lighting.top,lighting.width,lighting.height],['32px','24px','52px','52px']);
  assert.match(lighting.position,/32px 24px/);checks.push({lightingAnchoredToCompact:lighting});
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(output,'浏览器验证结果.json'),JSON.stringify({passed:true,at:new Date().toISOString(),checks,errors},null,2));
  console.log(JSON.stringify({passed:true,checks:checks.length,output}));
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
