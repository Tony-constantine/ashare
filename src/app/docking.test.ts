import {expect,it} from "vitest";
import {findSnap,placeDocked,planDockLayout,resolvePresentation,type SnapTarget} from "./docking";
const area={x:0,y:0,width:1920,height:1040};
const card={x:500,y:400,width:264,height:166};
const host:SnapTarget={id:"codex",title:"Codex",x:800,y:200,width:700,height:600};
it("snaps all four work-area edges and corners without covering the taskbar",()=>{
 for(const [x,y,expectedX,expectedY] of [[12,400,0,400],[1644,400,1656,400],[500,12,500,0],[500,860,500,874],[1640,860,1656,874]]){
  expect(findSnap({...card,x,y},area,[])?.rect).toEqual({...card,x:expectedX,y:expectedY});
 }
});
it("snaps outside each window edge and aligns nearby corners",()=>{
 for(const [x,y,expectedX,expectedY] of [[532,210,528,200],[1515,400,1508,400],[900,40,900,26],[900,801,900,808]]){
  expect(findSnap({...card,x,y},area,[host])?.rect).toEqual({...card,x:expectedX,y:expectedY});
 }
});
it("follows its host position and size without moving that host",()=>{
 const snapped=findSnap({...card,x:1515},area,[host])!;
 expect(snapped.dock.kind).toBe("window");
 expect(placeDocked(card,snapped.dock,area,[{...host,x:700,width:650,y:250}])).toEqual({...card,x:1358,y:450});
 expect(host.x).toBe(800);
 expect(placeDocked(card,snapped.dock,area,[])).toBeNull();
});
it("does not jump to distant, non-overlapping or offscreen edges",()=>{
 expect(findSnap(card,area,[host])).toBeNull();
 expect(findSnap({...card,x:532,y:850},area,[host])).toBeNull();
 expect(findSnap({...card,x:1515},area,[{...host,width:1100}])).toBeNull();
});
it("uses physical DPI coordinates on monitors to the left of the primary",()=>{
 const negative={x:-2560,y:-200,width:2560,height:1440};
 expect(findSnap({x:-2540,y:0,width:396,height:249},negative,[],1.5)?.rect.x).toBe(-2560);
 const target={...host,x:-1700,y:100,width:1000,height:900};
 expect(findSnap({x:-2278,y:300,width:540,height:450},negative,[target],1.5)?.rect.x).toBe(-2252);
});

it("keeps all Codex and stock information inside a fixed canvas that unfolds away from its host",()=>{
 const canvas={width:360,height:300};const area={x:0,y:0,width:2560,height:1600};
 const host={id:"roomy",x:800,y:500,width:700,height:600};
 for(const side of ['left','right','top','bottom'] as const){
  const dock={kind:'window' as const,id:host.id,side,offset:0};
  const compact=placeDocked(card,dock,area,[host])!;
  const layout=planDockLayout(compact,canvas,canvas,area,1,dock,[host]);
  expect(layout.compact.x).toBeGreaterThanOrEqual(0);expect(layout.compact.y).toBeGreaterThanOrEqual(0);
  expect(layout.compact.x+layout.compact.width).toBeLessThanOrEqual(360);
  expect(layout.compact.y+layout.compact.height).toBeLessThanOrEqual(300);
  if(side==='left')expect(layout.bounds.x+360).toBe(host.x-8);
  if(side==='right')expect(layout.bounds.x).toBe(host.x+host.width+8);
  if(side==='top')expect(layout.bounds.y+300).toBe(host.y-8); // May need fallback if host is too near the top.
  if(side==='bottom')expect(layout.bounds.y).toBe(host.y+host.height+8);
 }
});

it("captures an expanded card straddling each visible host edge",()=>{
 const room={x:0,y:0,width:2560,height:1600};
 const target={id:"front",x:700,y:500,width:700,height:600};
 for(const [side,x,y,expectedX,expectedY] of [
  ["left",520,650,332,650],["right",1220,650,1408,650],
  ["top",900,350,900,192],["bottom",900,950,900,1108],
 ] as const){
  const result=findSnap({x,y,width:360,height:300},room,[target]);
  expect(result?.dock).toMatchObject({kind:"window",id:"front",side});
  expect(result?.rect).toEqual({x:expectedX,y:expectedY,width:360,height:300});
 }
 expect(findSnap({x:900,y:650,width:360,height:300},room,[target])).toBeNull();
 expect(findSnap({x:1050,y:650,width:360,height:300},room,[target])).toBeNull();
});
it("captures screen overshoot without losing the release position",()=>{
 for(const [x,y,expectedX,expectedY] of [[-120,400,0,400],[1850,400,1560,400],[500,-100,500,0],[500,1000,500,740]]){
  expect(findSnap({x,y,width:360,height:300},area,[])?.rect).toEqual({x:expectedX,y:expectedY,width:360,height:300});
 }
});
it("keeps window docking available when only the inside of the host edge has room",()=>{
 const target={id:"near-right",x:700,y:200,width:1000,height:600};
 const dock={kind:"window" as const,id:target.id,side:"right" as const,offset:200};
 expect(placeDocked(card,dock,area,[target])).toEqual({...card,x:1428,y:400});
 const topDock={...dock,side:"top" as const,offset:200};
 expect(placeDocked({...card,height:300},topDock,area,[target])).toEqual({...card,x:900,y:208,height:300});
});
it("does not attach to an edge hidden behind an earlier window",()=>{
 const room={x:0,y:0,width:2560,height:1600};
 const covered={id:"back",x:700,y:500,width:700,height:600};
 const front={id:"front",x:1000,y:450,width:800,height:700};
 expect(findSnap({x:1220,y:650,width:360,height:300},room,[front,covered])).toBeNull();
});
it("keeps the tiny dock and its expanded detail inside one canvas near a host boundary",()=>{
 const room={x:0,y:0,width:2560,height:1600};
 const target={id:"near-right",x:1000,y:300,width:1300,height:700};
 const dock={kind:"window" as const,id:target.id,side:"right" as const,offset:100};
 const layout=planDockLayout({x:2308,y:400,width:52,height:52},{width:360,height:300},{width:360,height:300},room,1,dock,[target]);
 for(const rect of [layout.compact,layout.detail]){
  expect(rect.x).toBeGreaterThanOrEqual(0);expect(rect.y).toBeGreaterThanOrEqual(0);
  expect(rect.x+rect.width).toBeLessThanOrEqual(360);expect(rect.y+rect.height).toBeLessThanOrEqual(300);
 }
 expect(layout.bounds.x+layout.compact.x).toBe(2308);
});

it("expands around the round dock center along each host edge without drifting after another drop",()=>{
 const room={x:0,y:0,width:2560,height:1600};
 const target={id:"centered",x:700,y:500,width:700,height:600};
 const canvas={width:360,height:300};
 for(const side of ["left","right","top","bottom"] as const){
  let dock={kind:"window" as const,id:target.id,side,offset:200};
  let compact=placeDocked({x:0,y:0,width:52,height:52},dock,room,[target])!;
  const initial=planDockLayout(compact,canvas,canvas,room,1,dock,[target]);
  for(let repeat=0;repeat<3;repeat++){
   const layout=planDockLayout(compact,canvas,canvas,room,1,dock,[target]);
   const mini={...layout.compact,x:layout.bounds.x+layout.compact.x,y:layout.bounds.y+layout.compact.y};
   const detail={...layout.detail,x:layout.bounds.x+layout.detail.x,y:layout.bounds.y+layout.detail.y};
   if(side==="left"||side==="right")expect(detail.y+detail.height/2).toBe(mini.y+mini.height/2);
   else expect(detail.x+detail.width/2).toBe(mini.x+mini.width/2);
   expect(layout.bounds).toEqual(initial.bounds);
   // Re-dropping the expanded card shrinks around its existing center.
   compact={x:detail.x+(detail.width-52)/2,y:detail.y+(detail.height-52)/2,width:52,height:52};
   dock={...dock,offset:side==="left"||side==="right"?compact.y-target.y:compact.x-target.x};
  }
 }
});

it("prefers the foreground host under the drag over a nearer exposed edge behind it",()=>{
 const room={x:0,y:0,width:2560,height:1440};
 const front={id:"fixture",x:1407,y:600,width:602,height:632};
 const back={id:"codex",x:635,y:95,width:1892,height:1063};
 const result=findSnap({x:1869,y:993,width:360,height:300},room,[front,back]);
 expect(result?.dock).toMatchObject({kind:"window",id:"fixture",side:"right"});
 expect(result?.rect.x).toBe(2017);
});

it("can use an exposed rear host when the foreground window is not contacted",()=>{
 const room={x:0,y:0,width:2560,height:1440};
 const front={id:"fixture",x:1407,y:600,width:602,height:632};
 const back={id:"codex",x:635,y:95,width:1892,height:1063};
 expect(findSnap({x:2130,y:1000,width:360,height:300},room,[front,back])?.dock)
  .toMatchObject({kind:"window",id:"codex",side:"bottom"});
});


it("keeps a window candidate until its 40 DIP exit threshold without capturing a fresh one beyond 20 DIP",()=>{
 const previous={kind:"window" as const,id:host.id,side:"right" as const,offset:200};
 const drifting={...card,x:1538}; // 30px outside the 1508px dock point.
 expect(findSnap(drifting,area,[host])).toBeNull();
 expect(findSnap(drifting,area,[host],1,previous)?.dock).toMatchObject({kind:"window",id:host.id,side:"right",offset:200});
 expect(findSnap({...drifting,x:1548},area,[host],1,previous)?.dock.kind).toBe("window");
 expect(findSnap({...drifting,x:1549},area,[host],1,previous)).toBeNull();
});
it("retains the same exposed host during edge jitter but releases a fully obscured previous edge",()=>{
 const previous={kind:"window" as const,id:host.id,side:"right" as const,offset:200};
 const second={id:"second",x:1550,y:200,width:250,height:600};
 expect(findSnap({...card,x:1538},area,[second,host],1,previous)?.dock).toMatchObject({kind:"window",id:host.id});
 const cover={id:"cover",x:1300,y:100,width:400,height:800};
 expect(findSnap({...card,x:1538},area,[cover,host],1,previous)?.dock).not.toMatchObject({kind:"window",id:host.id});
});
it("applies the same 20 DIP enter and 40 DIP exit hysteresis to screen edges",()=>{
 const previous={kind:"screen" as const,horizontal:"left" as const,vertical:null};
 expect(findSnap({...card,x:30},area,[])).toBeNull();
 expect(findSnap({...card,x:30},area,[],1,previous)?.dock).toEqual(previous);
 expect(findSnap({...card,x:41},area,[],1,previous)).toBeNull();
});
it("binds the foreground maximized host at a shared screen edge instead of losing its identity",()=>{
 const maximized={id:"maximized",title:"Codex",...area};
 for(const [side,x,y] of [["left",10,300],["right",1646,300],["top",800,10],["bottom",800,864]] as const){
  expect(findSnap({...card,x,y},area,[maximized])?.dock).toMatchObject({kind:"window",id:"maximized",side});
 }
 // Old behavior screen-first is retained when the contacted host edge is not the screen edge.
 expect(findSnap({...card,x:1650,y:400},area,[host])?.dock).toMatchObject({kind:"screen",horizontal:"right"});
});
it("resolves only mini and card dimensions without treating an outside-edge flip as lack of space",()=>{
 const dock={kind:"window" as const,id:host.id,side:"right" as const,offset:200};
 expect(resolvePresentation("mini",dock,area)).toEqual({presentation:"mini",width:52,height:52});
 expect(resolvePresentation("card",dock,area)).toEqual({presentation:"card",width:264,height:166});
 expect(resolvePresentation("card",null,area)).toEqual({presentation:"card",width:264,height:166});
 const flushHost={...host,x:1200,width:720};
 const size=resolvePresentation("card",dock,area);
 const position=placeDocked({x:1900,y:400,width:size.width,height:size.height},dock,area,[flushHost]);
 expect(size.presentation).toBe("card");expect(position!.x+position!.width).toBeLessThanOrEqual(area.width);
});
it("falls back only when the work area cannot fit the requested density, including physical DPI and negative coordinates",()=>{
 const dock={kind:"screen" as const,horizontal:"left" as const,vertical:null};
 for(const scale of [1.25,1.5]){
  const room={x:-600,y:-100,width:Math.round(220*scale),height:Math.round(100*scale)};
  expect(resolvePresentation("mini",dock,room,scale)).toMatchObject({presentation:"mini",width:52,height:52});
  expect(resolvePresentation("card",dock,room,scale)).toMatchObject({presentation:"mini",width:52,height:52});
  const small={...room,width:Math.round(100*scale)};
  expect(resolvePresentation("card",dock,small,scale)).toEqual({presentation:"mini",width:52,height:52});
  const miniature={...small,width:40,height:35};
  const result=resolvePresentation("card",dock,miniature,scale);
  expect(result.width*scale).toBeLessThanOrEqual(miniature.width);
  expect(result.height*scale).toBeLessThanOrEqual(miniature.height);
 }
});

it("places each supported density at every edge and both retained layers inside a fixed canvas at 125 and 150 percent DPI",()=>{
 for(const scale of [1.25,1.5]){
  const room={x:-Math.round(2560*scale),y:-Math.round(200*scale),width:Math.round(2560*scale),height:Math.round(1600*scale)};
  const target={id:"scaled",x:room.x+Math.round(700*scale),y:room.y+Math.round(500*scale),width:Math.round(700*scale),height:Math.round(600*scale)};
  for(const side of ["left","right","top","bottom"] as const){
   const dock={kind:"window" as const,id:target.id,side,offset:Math.round(200*scale)};
   for(const density of ["mini","card"] as const){
    const size=resolvePresentation(density,dock,room,scale);
    const anchor=placeDocked({x:0,y:0,width:Math.round(size.width*scale),height:Math.round(size.height*scale)},dock,room,[target],scale)!;
    const layout=planDockLayout(anchor,{width:360,height:300},{width:360,height:300},room,scale,dock,[target]);
    expect(layout.compact.width).toBe(Math.round(size.width*scale)/scale);
    expect(layout.compact.height).toBe(Math.round(size.height*scale)/scale);
    for(const visible of [layout.compact,layout.detail]){
     expect(visible.x).toBeGreaterThanOrEqual(0);expect(visible.y).toBeGreaterThanOrEqual(0);
     expect(visible.x+visible.width).toBeLessThanOrEqual(360);
     expect(visible.y+visible.height).toBeLessThanOrEqual(300);
    }
    expect(layout.bounds.x).toBeGreaterThanOrEqual(room.x);expect(layout.bounds.y).toBeGreaterThanOrEqual(room.y);
    expect(layout.bounds.x+layout.bounds.width).toBeLessThanOrEqual(room.x+room.width);
    expect(layout.bounds.y+layout.bounds.height).toBeLessThanOrEqual(room.y+room.height);
    for(let repeat=0;repeat<10;repeat++)expect(planDockLayout(anchor,{width:360,height:300},{width:360,height:300},room,scale,dock,[target])).toEqual(layout);
   }
  }
 }
});

it("retains an inside-flipped card while adjusting its offset away from a screen-aligned host edge",()=>{
 const nearEdge={id:"near-edge",x:1100,y:200,width:700,height:600};
 const previous={kind:"window" as const,id:nearEdge.id,side:"right" as const,offset:200};
 const compactCard={x:0,y:0,width:264,height:166};
 const inside=placeDocked(compactCard,previous,area,[nearEdge])!;
 expect(inside.x).toBe(1528); // Outside 1808+264 is beyond the 1920px work area.
 const adjusted={...inside,y:inside.y+35};
 expect(findSnap(adjusted,area,[nearEdge],1,previous)?.dock).toMatchObject({...previous,offset:235});
 expect(findSnap({...adjusted,x:inside.x-30},area,[nearEdge])).toBeNull();
 expect(findSnap({...adjusted,x:inside.x-30},area,[nearEdge],1,previous)?.dock).toMatchObject({...previous,offset:235});
 expect(findSnap({...adjusted,x:inside.x-41},area,[nearEdge],1,previous)).toBeNull();
 // Do not treat the inside of a roomy host as a new attachment edge.
 const roomy={...nearEdge,width:400};
 expect(findSnap({...inside,x:roomy.x+roomy.width-8-compactCard.width},area,[roomy])).toBeNull();
});

it("recognizes each inside fallback edge without requiring the host itself to touch the screen",()=>{
 for(const [side,target] of [
  ["left",{id:"left",x:120,y:200,width:700,height:600}],
  ["right",{id:"right",x:1100,y:200,width:700,height:600}],
  ["top",{id:"top",x:800,y:40,width:700,height:600}],
  ["bottom",{id:"bottom",x:800,y:400,width:700,height:600}],
 ] as const){
  const dock={kind:"window" as const,id:target.id,side,offset:200};
  const inside=placeDocked({x:0,y:0,width:264,height:166},dock,area,[target])!;
  expect(findSnap(inside,area,[target],1,dock)?.dock).toMatchObject(dock);
 }
});
