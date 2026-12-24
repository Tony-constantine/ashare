const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage();
  await page.goto('http://127.0.0.1:5173');
  await page.evaluate(()=>{document.body.innerHTML=`<div class="interaction-zone is-ready is-compact density-mini" style="width:360px;height:300px"><div class="morph-surface" style="left:0;top:0;width:360px;height:300px;--clip-top:124px;--clip-bottom:124px;--clip-left:0px;--clip-right:308px"></div><div class="compact-layer" style="left:0;top:124px;width:52px;height:52px"></div></div>`;});
  await page.waitForTimeout(300);
  const samples=await page.evaluate(async()=>{
   const surface=document.querySelector('.morph-surface'),content=document.querySelector('.compact-layer');
   const samples=[];
   for(const x of [140,0,220,40]){
    surface.style.setProperty('--clip-left',`${x}px`);surface.style.setProperty('--clip-right',`${308-x}px`);content.style.left=`${x}px`;
    await new Promise(requestAnimationFrame);
    const clip=getComputedStyle(surface).clipPath;
    const inset=clip.slice(6).split(' round')[0].split(' ').map(parseFloat);
    samples.push({x,paintedLeft:inset[3],contentLeft:parseFloat(getComputedStyle(content).left)});
   }
   return samples;
  });
  fs.writeFileSync('文档/验证记录/2026-11-16-吸附抖动/定位采样.json',JSON.stringify(samples,null,2));
  for(const sample of samples)assert.equal(sample.paintedLeft,sample.contentLeft,'球底裁剪与内容必须逐帧同位');
  await page.evaluate(()=>document.querySelector('.interaction-zone').classList.add('is-morphing'));
  assert.match(await page.locator('.morph-surface').evaluate(el=>getComputedStyle(el).transitionProperty),/clip-path/);
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await page.locator('.morph-surface').evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
  console.log('PASS: four relocations align; folding motion retained; reduced motion instant');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
