// Browser presentation checks; uses the existing browser mocks, never native data.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const output = path.resolve('文档/验证记录/2026-11-10-前端动效');
fs.mkdirSync(output, { recursive: true });
const checks = [];
const base = process.env.FRONTEND_URL || 'http://127.0.0.1:5173';
(async () => {
 const browser = await chromium.launch({ channel: 'msedge', headless: true });
 try {
  const context = await browser.newContext({ viewport: { width: 800, height: 650 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
   localStorage.setItem('ashare-codex:active-module:v1', 'codex');
   localStorage.setItem('ashare-codex:presentation:v1', JSON.stringify({codex:'card',stocks:'card'}));
  });
  for (const [percent, band] of [[100,'ocean'],[75,'ocean'],[74,'cyan'],[50,'cyan'],[49,'amber'],[25,'amber'],[24,'red'],[0,'red']]) {
   await page.goto(`${base}/?remaining=${percent}`);
   await page.waitForTimeout(950);
   const ring = page.locator('.quota-ring');
   assert.equal(await ring.getAttribute('data-band'), band);
   assert.equal(await ring.getAttribute('aria-valuenow'), String(percent));
   assert.equal(await ring.locator('.quota-ring-value').innerText(), `${percent}%`);
   const geometry = await ring.evaluate(el => ({width:el.offsetWidth,height:el.offsetHeight,progress:getComputedStyle(el.querySelector('.ring-prog')).strokeWidth,glow:el.querySelector('.ring-glow').getAttribute('stroke-dasharray')}));
   assert.deepEqual([geometry.width,geometry.height], [100,100]);
   if(percent===0) assert.equal(geometry.glow, null);
   checks.push({percent,band,geometry});
   if([100,74,49,24,0].includes(percent)) await page.locator('.app-orb').screenshot({ path:path.join(output,`Codex-${percent}%-概览.png`) });
  }
  await page.locator('.app-orb').hover();
  await page.waitForTimeout(450);
  const quotaLayout=await page.locator('.app-card').evaluate(el=>({bottom:el.getBoundingClientRect().bottom,footerBottom:el.querySelector('.card-footer').getBoundingClientRect().bottom,footerChildren:el.querySelector('.card-footer').children.length}));
  assert.equal(quotaLayout.footerChildren,3); assert.ok(quotaLayout.footerBottom<=quotaLayout.bottom-8);
  await page.getByRole('button',{name:'刷新日志',exact:true}).click();
  assert.equal(await page.getByRole('dialog',{name:'刷新日志'}).count(), 1);
  const [download] = await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'导出 JSON'}).click()]);
  const downloadPath = path.join(output,'Codex-刷新日志.json');
  await download.saveAs(downloadPath);
  assert.ok(JSON.parse(fs.readFileSync(downloadPath,'utf8')).entries.length>0);
  await page.locator('.app-card').screenshot({path:path.join(output,'Codex-日志面板.png')});
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog').count(),0);
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'刷新日志');
  await page.getByRole('button',{name:'自选行情',exact:true}).click();
  await page.waitForTimeout(950);
  const rows = page.locator('.stock-row');
  assert.ok(await rows.count()>0);
  const metrics = await rows.first().evaluate(el => ({height:el.getBoundingClientRect().height,columns:getComputedStyle(el).gridTemplateColumns,children:el.children.length,visiblePrice:el.querySelector('.col-price > [aria-hidden]').textContent,price:el.querySelector('.col-price').title}));
  assert.equal(metrics.height,72); assert.equal(metrics.children,5); assert.equal(metrics.price,metrics.visiblePrice);
  assert.deepEqual(metrics.columns.split(' ').slice(1),['53px','46px','56px','20px']);
  assert.match(await page.locator('.trend-caption').innerText(),/09:30–15:00.*虚线为昨收/);
  for(const selector of ['.stock-toolbar input','.stock-toolbar button','.stock-list-header','.row-trend','.col-change','.stock-pct-pill','.row-remove','.phase-dot','.footer-phase','.footer-source','.footer-time','.stock-refresh']) assert.ok(await page.locator(selector).count()>0,selector);
  await rows.first().hover();
  await page.waitForTimeout(380);
  assert.equal(await rows.first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(245, 249, 255)');
  const footer = await page.locator('.stock-footer').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,buttonHeight:el.querySelector('.refresh-log-trigger').offsetHeight}));
  assert.ok(footer.scroll<=footer.width); assert.equal(footer.buttonHeight,22);
  await page.locator('.app-card').screenshot({path:path.join(output,'股票-五列与页脚.png')});
  checks.push({stocks:metrics,footer});
  await page.keyboard.press('Escape');
  await page.waitForTimeout(650);
  await page.locator('.app-orb').screenshot({path:path.join(output,'股票-概览四列.png')});
  // Mount the actual mini component in its existing 52px shell. Browser preview
  // intentionally has no native layout events, so it cannot select mini itself.
  await page.evaluate(async()=>{
   const reactModule=await import('/node_modules/.vite/deps/react.js'); const React=reactModule.default??reactModule;
   const client=await import('/node_modules/.vite/deps/react-dom_client.js'); const {createRoot}=client.default??client;
   const {default:DockedMetric}=await import('/src/app/DockedMetric.tsx');
   const host=document.createElement('div'); host.id='validation-mini';
   host.className='interaction-zone is-ready is-compact density-mini';
   host.style.cssText='position:absolute;left:650px;top:400px';document.body.append(host);
   const root=createRoot(host);
   window.renderValidationMini=(moduleId,metric)=>root.render(React.createElement('button',{className:'app-orb is-dock-chip density-mini'},React.createElement(DockedMetric,{moduleId,metric})));
   window.renderValidationMini('stocks',{value:'',tier:'up',label:'自选行情',rows:[{name:'特变电工',value:'18.91',change:'+2.16%',changePct:2.16,tier:'up'}]});
  });
  await page.waitForTimeout(850);
  const metric=await page.locator('#validation-mini .dock-mini-stock').evaluate(el=>({width:el.offsetWidth,height:el.offsetHeight,name:getComputedStyle(el.querySelector('.dock-mini-stock-name')).fontSize,price:getComputedStyle(el.querySelector('strong')).fontSize,pct:getComputedStyle(el.querySelector('.dock-mini-stock-values > span')).fontSize}));
  assert.deepEqual(metric,{width:40,height:40,name:'9px',price:'12px',pct:'9px'});
  await page.locator('#validation-mini .app-orb').screenshot({path:path.join(output,'股票-52像素迷你球.png')}); checks.push({mini:metric});
  await page.evaluate(()=>window.renderValidationMini('codex',{value:'',tier:'blue',label:'Codex',ring:{percent:75,label:'额度'},rows:[{name:'一周',value:'50%'}]}));
  await page.waitForTimeout(850);
  assert.equal(await page.locator('#validation-mini .ring-prog').first().evaluate(el=>getComputedStyle(el).strokeWidth),'2.5px');
  await page.locator('#validation-mini .app-orb').screenshot({path:path.join(output,'Codex-52像素迷你环.png')});
  await page.evaluate(()=>window.renderValidationMini('codex',{value:'',tier:'blue',label:'Codex',ring:{percent:24,label:'额度'},rows:[{name:'一周',value:'50%'}]}));
  await page.waitForTimeout(120);
  const mid=await page.locator('#validation-mini .ring-prog').evaluateAll(els=>els.map(el=>({opacity:Number(getComputedStyle(el).opacity),offset:Number(getComputedStyle(el).strokeDashoffset.replace('px',''))})));
  assert.ok(mid.some(layer=>layer.opacity>0&&layer.opacity<1));
  await page.waitForTimeout(650);
  const end=await page.locator('#validation-mini .ring-prog').evaluateAll(els=>els.map(el=>({opacity:Number(getComputedStyle(el).opacity),offset:Number(getComputedStyle(el).strokeDashoffset.replace('px',''))})));
  assert.ok(end.some(layer=>layer.opacity===1));
  assert.ok(Math.abs(end[0].offset-2*Math.PI*17.5*.76)<.01);
  checks.push({crossfade:{mid,end}});
  const reduced = await browser.newContext({viewport:{width:800,height:650},reducedMotion:'reduce'});
  const rp = await reduced.newPage(); await rp.goto(`${base}/?remaining=24`); await rp.waitForTimeout(100);
  await rp.locator('.app-orb').hover(); await rp.waitForTimeout(200);
  const reducedStyles=await rp.evaluate(()=>Array.from(document.querySelectorAll('.quota-ring,.ring-prog,.ring-glow,.quota-bar-progress,.primary-metric')).map(el=>({class:el.className.baseVal??el.className,animation:getComputedStyle(el).animationName,transition:getComputedStyle(el).transitionProperty,transform:getComputedStyle(el).transform})));
  assert.ok(reducedStyles.every(style=>style.animation==='none'&&style.transition==='none'));
  assert.equal(await rp.locator('.quota-ring-value').innerText(),'24%');
  checks.push({reduced:reducedStyles});
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(output,'浏览器验证结果.json'),JSON.stringify({passed:true,at:new Date().toISOString(),mockData:true,checks,errors},null,2));
  console.log(JSON.stringify({passed:true,checks:checks.length,output},null,2));
 } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
