import {expect,it} from "vitest";
import {settleProgress} from "./dockMotion";
it("lands monotonically without overshooting a screen edge",()=>{
 let last=0;
 for(let i=0;i<=1000;i++){const current=settleProgress(i/1000);expect(current).toBeGreaterThanOrEqual(last);expect(current).toBeLessThanOrEqual(1);last=current;}
 expect(settleProgress(0)).toBe(0);expect(settleProgress(1)).toBe(1);
 expect(settleProgress(.5)).toBeGreaterThan(.9);
});

it("names the concrete window and side and distinguishes a screen candidate",async()=>{
 const {dockCaption}=await import('./dockMotion');
 expect(dockCaption({phase:'near',edges:['left'],kind:'window',title:'Codex 2',side:'right'},'zh')).toBe('松开以吸附 Codex 2 · 右侧');
 expect(dockCaption({phase:'near',edges:['right'],kind:'screen',side:'right'},'zh')).toBe('贴靠屏幕右侧');
});
