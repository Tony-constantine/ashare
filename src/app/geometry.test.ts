import {expect,it} from "vitest";
import {centeredBounds,revealInsets,planCanvas} from "./geometry";
it("expands equally on all sides away from edges",()=>{
 const anchor={x:400,y:300,width:264,height:166}; const bounds=centeredBounds(anchor,{width:360,height:300},{x:0,y:0,width:1920,height:1040});
 expect(bounds).toEqual({x:352,y:233,width:360,height:300});
 expect(revealInsets(anchor,bounds,1)).toEqual({left:48,right:48,top:67,bottom:67});
});
it("keeps all four corners within the work area and restores the compact position",()=>{
 const area={x:-1920,y:-200,width:1920,height:1040};
 for(const x of [-1920,-264]) for(const y of [-200,674]) {
  const anchor={x,y,width:264,height:166};
  const bounds=centeredBounds(anchor,{width:360,height:460},area);
  expect(bounds.x).toBeGreaterThanOrEqual(area.x);expect(bounds.y).toBeGreaterThanOrEqual(area.y);
  expect(bounds.x+bounds.width).toBeLessThanOrEqual(0);expect(bounds.y+bounds.height).toBeLessThanOrEqual(840);
  const inset=revealInsets(anchor,bounds,1);
  expect(bounds.x+inset.left).toBe(x);expect(bounds.y+inset.top).toBe(y);
  for(let n=0;n<10;n++) expect(centeredBounds(anchor,anchor,area)).toEqual(anchor);
 }
});
it("uses physical coordinates and logical insets on scaled displays",()=>{
 const anchor={x:600,y:450,width:396,height:249};const bounds=centeredBounds(anchor,{width:540,height:450},{x:0,y:0,width:2560,height:1400});
 const inset=revealInsets(anchor,bounds,1.5);
 expect(inset.left).toBe(48);expect(Math.abs(inset.top-67)).toBeLessThan(1);
});

it("fits the stable canvas and both content layers at every work-area corner",()=>{
 const area={x:-1920,y:0,width:1920,height:1040};
 for(const x of [-1920,-264])for(const y of [0,874]){
  const anchor={x,y,width:264,height:166};
  const layout=planCanvas(anchor,{width:360,height:460},{width:360,height:300},area);
  expect(layout.bounds.x+layout.compact.x).toBe(x);expect(layout.bounds.y+layout.compact.y).toBe(y);
  expect(layout.detail.x).toBeGreaterThanOrEqual(0);expect(layout.detail.y).toBeGreaterThanOrEqual(0);
  expect(layout.detail.x+layout.detail.width).toBeLessThanOrEqual(layout.bounds.width);
  expect(layout.detail.y+layout.detail.height).toBeLessThanOrEqual(layout.bounds.height);
 }
});
