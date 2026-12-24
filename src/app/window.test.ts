// @vitest-environment jsdom
import {beforeEach,expect,it,vi} from "vitest";
const native=vi.hoisted(()=>({position:{x:500,y:300},size:{width:264,height:166},calls:0,pressed:false,scale:1,area:{x:0,y:0,width:1920,height:1040},failRegion:false,queryDeferred:null as null|(()=>Promise<unknown>),hostState:"visible",failQuery:false,failDrag:false,regions:[] as unknown[],bindings:[] as unknown[],targets:[] as Array<{id:string;x:number;y:number;width:number;height:number}>,moved:null as null|((event:{payload:{x:number;y:number}})=>void)}));
vi.mock("@tauri-apps/api/core",()=>({invoke:vi.fn(async(name: string,args: {x:number;y:number;width:number;height:number;binding?:unknown})=>{
 if(name==="configure_dock_follow"){native.bindings.push(args?.binding);return;}
 if(name==="query_dock_host"){
  if(native.queryDeferred)return native.queryDeferred();
  if(native.failQuery)throw Error('temporary enumeration failure');
  const target=native.targets[0];return {state:native.hostState==='visible'&&!target?'destroyed':native.hostState,target};
 }
 if(name==="get_snap_targets")return native.targets;
 if(name==="get_pointer_state")return {pressed:native.pressed,inside:true};
 if(name==="set_window_region"){if(native.failRegion)throw Error("region rejected");native.regions.push(args);return;}
 expect(name).toBe("set_window_bounds");native.calls++;
 native.position={x:args.x,y:args.y};native.size={width:args.width,height:args.height};
})}));
vi.mock("@tauri-apps/api/window",()=>({
 currentMonitor:async()=>({workArea:{position:{x:native.area.x,y:native.area.y},size:{width:native.area.width,height:native.area.height}},scaleFactor:native.scale}),
 getCurrentWindow:()=>({onMoved:async(callback:typeof native.moved)=>{native.moved=callback;return ()=>{native.moved=null;};},isVisible:async()=>true,startDragging:async()=>{if(native.failDrag)throw Error("drag rejected");},outerPosition:async()=>({...native.position}),outerSize:async()=>({...native.size})}),
 LogicalSize:class {},PhysicalPosition:class {},
}));
beforeEach(()=>{vi.resetModules();Object.assign(window,{__TAURI_INTERNALS__:{}});native.position={x:500,y:300};native.size={width:264,height:166};localStorage.clear();native.scale=1;native.area={x:0,y:0,width:1920,height:1040};native.failRegion=false;native.queryDeferred=null;native.hostState="visible";native.failQuery=false;native.failDrag=false;native.regions=[];native.calls=0;native.pressed=false;native.bindings=[];native.targets=[];native.moved=null;});
it("Alt+Q recovery clears a minimized host binding without restoring its old topmost policy",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  const drag=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await drag;
  expect((await api.resizeWindow(api.COLLAPSED_SIZE))?.hostId).toBe('host');
  native.hostState='minimized';native.targets=[];localStorage.setItem('ashare-codex:always-on-top:v1','0');
  native.bindings=[];
  const layout=await api.recoverWindowFromAttachment();
  expect(layout).toMatchObject({docked:false,attachment:'free',presentation:'mini',compact:{width:52,height:52}});
  expect(layout?.hostId).toBeUndefined();
  expect(native.bindings.every(binding=>binding===null)).toBe(true);
  const {invoke}=await import('@tauri-apps/api/core');
  expect(invoke).toHaveBeenCalledWith('configure_dock_follow',expect.objectContaining({binding:null,restoreTopmost:true}));
  expect((await api.resizeWindow({width:360,height:300}))?.attachment).toBe('free');
 }finally{vi.useRealTimers();}
});
it("Alt+Q invalidates an in-flight host query before it can restore the old attachment",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  const drag=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await drag;
  let resolve!:(value:unknown)=>void;
  native.queryDeferred=()=>new Promise(done=>{resolve=done;});
  const older=api.resizeWindow({width:360,height:300});await vi.advanceTimersByTimeAsync(1);
  const recovery=api.recoverWindowFromAttachment();
  native.queryDeferred=null;native.bindings=[];resolve({state:'visible',target:native.targets[0]});
  await older;const layout=await recovery;
  expect(layout?.attachment).toBe('free');expect(layout?.docked).toBe(false);
  expect(native.bindings.every(binding=>binding===null)).toBe(true);
 }finally{vi.useRealTimers();}
});
it("Alt+Q cancels a held native drag so release cannot reattach the rescued indicator",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  let drag=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await drag;
  native.pressed=true;drag=api.startNativeDrag();await vi.advanceTimersByTimeAsync(50);
  native.bindings=[];const recovered=await api.recoverWindowFromAttachment();
  expect(recovered?.attachment).toBe('free');
  native.pressed=false;await vi.advanceTimersByTimeAsync(500);await drag;
  expect((await api.resizeWindow(api.COLLAPSED_SIZE))?.attachment).toBe('free');
  expect(native.bindings.every(binding=>binding===null)).toBe(true);
 }finally{vi.useRealTimers();}
});
it("preserves center with atomic bounds updates and restores compact position repeatedly",async()=>{
 const {resizeWindow,COLLAPSED_SIZE}=await import("./window");
 for(let i=0;i<10;i++) {
  const inset=await resizeWindow({width:360,height:300});
  expect(native.position).toEqual({x:452,y:153});expect(inset?.insets).toEqual({left:48,top:67,right:48,bottom:67});
  const compact=await resizeWindow(COLLAPSED_SIZE);expect(native.position.x+compact!.compact.x).toBe(500);expect(native.position.y+compact!.compact.y).toBe(300);
 }
 expect(native.calls).toBe(1);
});
it("expands inward at bottom-right and restores the compact anchor",async()=>{
 native.position={x:1656,y:874};
 const {resizeWindow,COLLAPSED_SIZE}=await import("./window");
 const inset=await resizeWindow({width:360,height:460});
 expect(native.position).toEqual({x:1560,y:580});expect(inset?.insets).toEqual({left:96,right:0,top:294,bottom:0});
 const compact=await resizeWindow(COLLAPSED_SIZE);expect(native.position.x+compact!.compact.x).toBe(1656);expect(native.position.y+compact!.compact.y).toBe(874);
});
it("moves the compact anchor with a manually dragged expanded card",async()=>{
 const {resizeWindow,COLLAPSED_SIZE}=await import("./window");
 await resizeWindow({width:360,height:300});
 native.position={x:native.position.x+100,y:native.position.y+50};
 const compact=await resizeWindow(COLLAPSED_SIZE);expect(native.position.x+compact!.compact.x).toBe(600);expect(native.position.y+compact!.compact.y).toBe(350);
});

it("does not move or resize the native WebView during repeated hover transitions",async()=>{
 const {resizeWindow,COLLAPSED_SIZE}=await import("./window");
 await resizeWindow(COLLAPSED_SIZE);
 native.calls=0;
 for(let i=0;i<5;i++) {await resizeWindow({width:360,height:300});await resizeWindow(COLLAPSED_SIZE);}
 expect(native.calls).toBe(0);
});

it("keeps native dragging active until the physical mouse button is released",async()=>{
 vi.useFakeTimers();
 try {
  const {startNativeDrag}=await import('./window');native.pressed=true;let done=false;
  const drag=startNativeDrag().then(pointer=>{done=true;return pointer;});
  await vi.advanceTimersByTimeAsync(1_000);expect(done).toBe(false);
  native.pressed=false;await vi.advanceTimersByTimeAsync(100);
  expect(await drag).toEqual({pressed:false,inside:true});expect(done).toBe(true);
 }finally{vi.useRealTimers();}
});

it("snaps the visible compact edge and keeps it anchored during expansion",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});
  await api.resizeWindow(api.COLLAPSED_SIZE);
  native.position.x=-34; // Visible compact starts 14px from the left work-area edge.
  const drag=api.startNativeDrag();await vi.advanceTimersByTimeAsync(300);await drag;
  const compact=await api.resizeWindow(api.COLLAPSED_SIZE);
  expect(compact!.bounds.x+compact!.compact.x).toBe(0);
  const detail=await api.resizeWindow({width:360,height:300});
  expect(detail!.bounds.x+detail!.detail.x).toBe(0);expect(detail!.bounds).toEqual(compact!.bounds);
 }finally{vi.useRealTimers();}
});
it("attaches to an ordinary window, follows it, and detaches on another drag",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});
  await api.resizeWindow(api.COLLAPSED_SIZE);const stop=await api.installEdgeSnap();
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];
  native.position.x=1460; // Compact x=1508, exactly the host right edge plus the 8px gap.
  let pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(300);await pending;
  native.targets=[{...native.targets[0],x:700}];await vi.advanceTimersByTimeAsync(550);
  let layout=await api.resizeWindow(api.COLLAPSED_SIZE);
  expect(layout!.bounds.x+layout!.compact.x).toBe(1408);
  api.cancelWindowMotion(); // A plain pointer press/button click must preserve docking.
  const detail=await api.resizeWindow({width:360,height:300});expect(detail!.bounds).toEqual(layout!.bounds);
  expect(detail!.bounds.x+detail!.detail.x).toBe(1408);await api.resizeWindow(api.COLLAPSED_SIZE);
  native.position.x=350;pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(300);await pending;
  layout=await api.resizeWindow(api.COLLAPSED_SIZE);const detached=layout!.bounds.x+layout!.compact.x;
  native.targets=[{...native.targets[0],x:800}];await vi.advanceTimersByTimeAsync(550);
  layout=await api.resizeWindow(api.COLLAPSED_SIZE);expect(layout!.bounds.x+layout!.compact.x).toBe(detached);stop?.();
 }finally{vi.useRealTimers();}
});

it("honors reduced motion by landing without requesting animation frames",async()=>{
 vi.useFakeTimers();const media=window.matchMedia;
 window.matchMedia=vi.fn().mockReturnValue({matches:true});window.requestAnimationFrame=vi.fn();
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  native.position.x=-34;await api.startNativeDrag();
  expect(window.requestAnimationFrame).not.toHaveBeenCalled();
  const layout=await api.resizeWindow(api.COLLAPSED_SIZE);expect(layout!.bounds.x+layout!.compact.x).toBe(0);
 }finally{window.matchMedia=media;vi.useRealTimers();}
});

it("captures an expanded card crossing the host edge and folds to the default mini",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});
  await api.resizeWindow({width:360,height:300});
  native.targets=[{id:'host',x:700,y:100,width:700,height:700}];
  native.position={x:1240,y:200}; // The host edge cuts through the card, as in the user's video.
  const pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await pending;
  const compact=await api.resizeWindow(api.COLLAPSED_SIZE);
  // Attached windows default to a 52px mini; free windows retain their overview card.
  expect(compact?.docked).toBe(true);expect(compact?.compact.width).toBe(52);expect(compact?.compact.height).toBe(52);
  expect(compact!.bounds.x+compact!.compact.x).toBe(1408);
  const detail=await api.resizeWindow({width:360,height:300});expect(detail!.bounds).toEqual(compact!.bounds);
  expect(detail?.compact.width).toBe(52);
 }finally{vi.useRealTimers();}
});
it("captures the actual overshot screen edge before re-centering the expanded canvas",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});
  await api.resizeWindow({width:360,height:300});native.position={x:1905,y:200};
  const pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await pending;
  const compact=await api.resizeWindow(api.COLLAPSED_SIZE);
  expect(compact?.docked).toBe(true);expect(compact!.bounds.x+compact!.compact.x+compact!.compact.width).toBe(1920);
 }finally{vi.useRealTimers();}
});

it("synchronizes the free card and input region when its dock host disappears",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});
  await api.resizeWindow(api.COLLAPSED_SIZE);const stop=await api.installEdgeSnap();
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  const pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await pending;
  const received:{layout?:Awaited<ReturnType<typeof api.resizeWindow>>}={};const off=api.onWindowLayout(value=>{received.layout=value;});
  native.targets=[];await vi.advanceTimersByTimeAsync(550);
  expect(received.layout?.docked).toBe(false);expect(received.layout?.compact.width).toBe(264);expect(received.layout?.compact.height).toBe(166);
  off();stop?.();
 }finally{vi.useRealTimers();}
});

it("keeps host-follow maintenance active while the host is dragged with the mouse held",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  const stop=await api.installEdgeSnap();native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  const pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await pending;
  native.pressed=true;native.targets=[{...native.targets[0],x:700}];
  await vi.advanceTimersByTimeAsync(550);
  // A layout request during the held host drag must use the new live target.
  const layout=await api.resizeWindow(api.COLLAPSED_SIZE);
  expect(layout!.bounds.x+layout!.compact.x).toBe(1408);stop?.();
 }finally{vi.useRealTimers();}
});
it("binds native continuous following and cancels it before dragging the floating window",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  let pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await pending;
  expect(native.bindings).toContainEqual(expect.objectContaining({hostId:'host',side:'right',visible:expect.objectContaining({width:52,height:52})}));
  native.bindings=[];native.targets=[];native.position.x=500;
  pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await pending;
  expect(native.bindings[0]).toBeNull();
 }finally{vi.useRealTimers();}
});

it("defaults a window binding to mini, preserves each chosen density through ten hovers",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  const pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await pending;
  const mini=await api.resizeWindow(api.COLLAPSED_SIZE);expect(mini?.presentation).toBe('mini');expect(mini?.compact.width).toBe(52);
  for(const presentation of ['mini','card'] as const){
   await api.setWindowPresentation(presentation);const first=await api.resizeWindow(api.COLLAPSED_SIZE);
   native.calls=0;
   for(let i=0;i<10;i++){await api.resizeWindow({width:360,height:300});const last=await api.resizeWindow(api.COLLAPSED_SIZE);expect(last?.bounds).toEqual(first?.bounds);expect(last?.presentation).toBe(presentation);}
   expect(native.calls).toBe(0);
   expect(native.bindings[native.bindings.length-1]).toMatchObject({visible:expect.objectContaining({width:first!.compact.width,height:first!.compact.height})});
  }
 }finally{vi.useRealTimers();}
});
it("does not clear a binding during a failed native drag or temporary host absence",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);const stop=await api.installEdgeSnap();
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  const pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await pending;
  native.failDrag=true;await expect(api.startNativeDrag()).rejects.toThrow('drag rejected');native.failDrag=false;
  expect((await api.resizeWindow(api.COLLAPSED_SIZE))?.docked).toBe(true);
  native.hostState='minimized';native.targets=[];await vi.advanceTimersByTimeAsync(550);
  expect((await api.resizeWindow(api.COLLAPSED_SIZE))?.docked).toBe(true);
  native.failQuery=true;await vi.advanceTimersByTimeAsync(550);
  expect((await api.resizeWindow(api.COLLAPSED_SIZE))?.docked).toBe(true);stop?.();
 }finally{vi.useRealTimers();}
});


it("commits along-edge relocation only on release and preserves identity during the held gesture",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  let pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await pending;
  const before=await api.resizeWindow(api.COLLAPSED_SIZE);native.pressed=true;native.position.y+=70;
  pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(100);
  const regionCount=native.regions.length;const held=await api.resizeWindow(api.COLLAPSED_SIZE);expect(native.regions.length).toBe(regionCount);expect(held?.hostId).toBe('host');expect(held?.dockRevision).toBe(before?.dockRevision);
  native.pressed=false;await vi.advanceTimersByTimeAsync(500);await pending;
  const after=await api.resizeWindow(api.COLLAPSED_SIZE);expect(after?.hostId).toBe('host');
  expect(after!.bounds.y+after!.compact.y).toBe(before!.bounds.y+before!.compact.y+70);
 }finally{vi.useRealTimers();}
});

it("ignores a stale destroyed response after a newer pointer gesture invalidates its query",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  const drag=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await drag;
  let resolve!:(value:unknown)=>void;native.queryDeferred=()=>new Promise(done=>{resolve=done;});
  const pending=api.resizeWindow(api.COLLAPSED_SIZE);await vi.advanceTimersByTimeAsync(1);
  api.cancelWindowMotion();resolve({state:'destroyed'});native.queryDeferred=null;await pending;
  expect((await api.resizeWindow(api.COLLAPSED_SIZE))?.hostId).toBe('host');
 }finally{vi.useRealTimers();}
});

it("does not report a new binding as successful when native identity validation is unavailable",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;native.failQuery=true;
  const check=expect(api.startNativeDrag()).rejects.toThrow();await vi.advanceTimersByTimeAsync(500);await check;
  expect((await api.resizeWindow(api.COLLAPSED_SIZE))?.docked).toBe(false);
 }finally{vi.useRealTimers();}
});

it("keeps a freely dragged expanded card's native region expanded when no candidate is selected",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow({width:360,height:300});
  native.position.x+=80;
  const pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await pending;
  expect(native.regions[native.regions.length-1]).toMatchObject({width:360,height:300});
 }finally{vi.useRealTimers();}
});

it("does not silently attach a free card after native positioning or z-order events without a drag gesture",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);const stop=await api.installEdgeSnap();
  await vi.advanceTimersByTimeAsync(300);
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  native.moved?.({payload:{...native.position}});await vi.advanceTimersByTimeAsync(500);
  expect((await api.resizeWindow(api.COLLAPSED_SIZE))?.docked).toBe(false);stop?.();
 }finally{vi.useRealTimers();}
});

it("changes a free card to an explicit mini without creating a binding and preserves its center",async()=>{
 const api=await import('./window');api.configureWindowCanvas({width:360,height:300});
 const card=await api.resizeWindow(api.COLLAPSED_SIZE);
 const mini=await api.setWindowPresentation('mini');
 expect(card?.presentation).toBe('card');expect(mini).toMatchObject({presentation:'mini',docked:false,attachment:'free',compact:{width:52,height:52}});
 expect(mini!.bounds.x+mini!.compact.x+26).toBe(card!.bounds.x+card!.compact.x+132);
 expect(mini!.bounds.y+mini!.compact.y+26).toBe(card!.bounds.y+card!.compact.y+83);
 expect(native.bindings.every(binding=>binding===null)).toBe(true);
 const back=await api.setWindowPresentation('card');expect(back?.bounds).toEqual(card?.bounds);expect(back?.compact).toEqual(card?.compact);
});
it("serializes rapid shape shortcuts and keeps the expanded region expanded",async()=>{
 const api=await import('./window');api.configureWindowCanvas({width:360,height:300});
 await api.resizeWindow({width:360,height:300});
 const layouts=await Promise.all([api.cycleWindowPresentation(),api.cycleWindowPresentation(),api.cycleWindowPresentation()]);
 expect(layouts.map(layout=>layout?.presentation)).toEqual(['mini','card','mini']);
 expect(layouts.every(layout=>layout?.attachment==='free')).toBe(true);
 expect(native.regions[native.regions.length-1]).toMatchObject({width:360,height:300});
 expect((await api.resizeWindow(api.COLLAPSED_SIZE))?.presentation).toBe('mini');
});
it("keeps shape shortcut choices with the module that received the gesture",async()=>{
 const api=await import('./window');api.configureWindowCanvas({width:360,height:300});
 await api.resizeWindow(api.COLLAPSED_SIZE);
 const queued=api.cycleWindowPresentation();api.setWindowModule('stocks');await queued;
 expect((await api.resizeWindow(api.COLLAPSED_SIZE))?.presentation).toBe('card');
 api.setWindowModule('codex');expect((await api.resizeWindow(api.COLLAPSED_SIZE))?.presentation).toBe('mini');
});
it("cycles an attached mini without changing host identity, edge or along-edge center",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  const pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await pending;
  const mini=await api.resizeWindow(api.COLLAPSED_SIZE);const card=await api.cycleWindowPresentation();
  expect(card).toMatchObject({hostId:'host',presentation:'card',attachment:'window',dockRevision:mini?.dockRevision});
  expect(card!.bounds.x+card!.compact.x).toBe(1508);
  expect(card!.bounds.y+card!.compact.y+83).toBe(mini!.bounds.y+mini!.compact.y+26);
  expect(native.bindings[native.bindings.length-1]).toMatchObject({hostId:'host',side:'right'});
 }finally{vi.useRealTimers();}
});
it("preserves an explicitly selected mini when dragged away from its host",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  let pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await pending;
  await api.setWindowPresentation('mini');native.position.x=350;
  pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await pending;
  expect(await api.resizeWindow(api.COLLAPSED_SIZE)).toMatchObject({presentation:'mini',attachment:'free',docked:false,compact:{width:52,height:52}});
 }finally{vi.useRealTimers();}
});
it("preserves an explicitly selected mini after the bound host is destroyed",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);const stop=await api.installEdgeSnap();
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  const pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(500);await pending;
  await api.setWindowPresentation('mini');native.targets=[];await vi.advanceTimersByTimeAsync(550);
  expect(await api.resizeWindow(api.COLLAPSED_SIZE)).toMatchObject({presentation:'mini',attachment:'free',docked:false});stop?.();
 }finally{vi.useRealTimers();}
});
it("lands a mini by its visible distance without animating the transparent canvas rebase",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});
  await api.setWindowPresentation('mini');
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];
  const initial=await api.resizeWindow(api.COLLAPSED_SIZE);
  native.position={x:1500-initial!.compact.x,y:400-initial!.compact.y};
  const startX=native.position.x;const {invoke}=await import('@tauri-apps/api/core');vi.mocked(invoke).mockClear();
  const pending=api.startNativeDrag();await vi.advanceTimersByTimeAsync(600);await pending;
  const moves=vi.mocked(invoke).mock.calls.filter(([name])=>name==='set_window_bounds').map(([,args])=>args as {x:number});
  // Only the last call may rebase transparent margins. Landing itself is 8px.
  expect(moves.length).toBeGreaterThan(2);
  for(const move of moves.slice(0,-1))expect(Math.abs(move.x-startX)).toBeLessThanOrEqual(8);
  const final=await api.resizeWindow(api.COLLAPSED_SIZE);
  expect(final!.bounds.x+final!.compact.x).toBe(1508);
 }finally{vi.useRealTimers();}
});
it("clears candidate feedback when the released drop fails native identity validation",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 const events:Array<{phase:string}>=[];const receive=(event:Event)=>events.push((event as CustomEvent).detail);
 window.addEventListener('ashare:dock-feedback',receive);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;native.failQuery=true;
  const check=expect(api.startNativeDrag()).rejects.toThrow();await vi.advanceTimersByTimeAsync(500);await check;
  expect(events.some(event=>event.phase==='snapping')).toBe(true);expect(events[events.length-1].phase).toBe('idle');
  expect((await api.resizeWindow(api.COLLAPSED_SIZE))?.docked).toBe(false);
 }finally{window.removeEventListener('ashare:dock-feedback',receive);vi.useRealTimers();}
});

it("keeps free mini/card switches inside negative-coordinate work areas at 125% and 150% DPI",async()=>{
 const api=await import('./window');api.configureWindowCanvas({width:360,height:300});
 for(const scale of [1.25,1.5]){
  native.scale=scale;native.area={x:-1920,y:-200,width:1920,height:1040};native.position={x:-100,y:800};
  for(const presentation of ['mini','card','mini'] as const){
   const layout=await api.setWindowPresentation(presentation);expect(layout?.scale).toBe(scale);expect(layout?.presentation).toBe(presentation);expect(layout?.attachment).toBe('free');
   expect(layout?.compact.width).toBe(presentation==='mini'?52:264);
   const x=layout!.bounds.x+layout!.compact.x*scale,y=layout!.bounds.y+layout!.compact.y*scale;
   expect(x).toBeGreaterThanOrEqual(native.area.x);expect(y).toBeGreaterThanOrEqual(native.area.y);
   expect(x+layout!.compact.width*scale).toBeLessThanOrEqual(0);expect(y+layout!.compact.height*scale).toBeLessThanOrEqual(840);
  }
 }
});
it("clears candidate feedback even if restoring the old native region also fails",async()=>{
 vi.useFakeTimers();window.requestAnimationFrame=callback=>window.setTimeout(()=>callback(performance.now()),16);
 const phases:string[]=[];const receive=(event:Event)=>phases.push((event as CustomEvent).detail.phase);
 window.addEventListener('ashare:dock-feedback',receive);
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  native.targets=[{id:'host',x:800,y:200,width:700,height:600}];native.position.x=1460;
  native.queryDeferred=async()=>{native.failRegion=true;throw Error('identity unavailable');};
  const check=expect(api.startNativeDrag()).rejects.toThrow('region rejected');await vi.advanceTimersByTimeAsync(500);await check;
  expect(phases).toContain('snapping');expect(phases[phases.length-1]).toBe('idle');
 }finally{native.failRegion=false;window.removeEventListener('ashare:dock-feedback',receive);vi.useRealTimers();}
});

it("keeps only the old/new compact union visible until the 260ms shape morph finishes",async()=>{
 vi.useFakeTimers();
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});
  const card=await api.resizeWindow(api.COLLAPSED_SIZE);native.regions=[];
  const mini=await api.cycleWindowPresentation();
  const union={x:card!.bounds.x+card!.compact.x-mini!.bounds.x,y:card!.bounds.y+card!.compact.y-mini!.bounds.y,width:264,height:166};
  expect(native.regions[native.regions.length-1]).toEqual(union);
  expect(union.width*union.height).toBeLessThan(360*300);
  await vi.advanceTimersByTimeAsync(259);expect(native.regions[native.regions.length-1]).toEqual(union);
  await vi.advanceTimersByTimeAsync(1);expect(native.regions[native.regions.length-1]).toEqual({x:mini!.compact.x,y:mini!.compact.y,width:52,height:52});
 }finally{vi.useRealTimers();}
});
it("replaces an old shape trim on rapid reversal and cancels trimming when detail opens",async()=>{
 vi.useFakeTimers();
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  await api.cycleWindowPresentation();await vi.advanceTimersByTimeAsync(100);
  const card=await api.cycleWindowPresentation();await vi.advanceTimersByTimeAsync(161);
  expect(native.regions[native.regions.length-1]).toEqual({x:card!.compact.x,y:card!.compact.y,width:264,height:166});
  await api.cycleWindowPresentation();await vi.advanceTimersByTimeAsync(100);
  await api.resizeWindow({width:360,height:300});const count=native.regions.length;
  await vi.advanceTimersByTimeAsync(500);expect(native.regions.length).toBe(count);
  expect(native.regions[native.regions.length-1]).toMatchObject({width:360,height:300});
 }finally{vi.useRealTimers();}
});
it("keeps a shape morph region until its original deadline across duplicate compact layout requests",async()=>{
 vi.useFakeTimers();
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  const mini=await api.cycleWindowPresentation();await vi.advanceTimersByTimeAsync(100);
  await api.resizeWindow(api.COLLAPSED_SIZE);expect(native.regions[native.regions.length-1]).toMatchObject({width:264,height:166});
  await vi.advanceTimersByTimeAsync(160);expect(native.regions[native.regions.length-1]).toEqual({x:mini!.compact.x,y:mini!.compact.y,width:52,height:52});
 }finally{vi.useRealTimers();}
});

it("cancels a pending shape trim while the user holds a new native drag",async()=>{
 vi.useFakeTimers();
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  await api.cycleWindowPresentation();await vi.advanceTimersByTimeAsync(100);native.pressed=true;
  const drag=api.startNativeDrag();await vi.advanceTimersByTimeAsync(300);
  expect(native.regions[native.regions.length-1]).toMatchObject({width:360,height:300});
  native.pressed=false;await vi.advanceTimersByTimeAsync(100);await drag;
  expect(native.regions[native.regions.length-1]).toMatchObject({width:52,height:52});
 }finally{vi.useRealTimers();}
});
it("clips a shape change immediately when the user requests reduced motion",async()=>{
 vi.useFakeTimers();const media=window.matchMedia;window.matchMedia=vi.fn().mockReturnValue({matches:true});
 try{
  const api=await import('./window');api.configureWindowCanvas({width:360,height:300});await api.resizeWindow(api.COLLAPSED_SIZE);
  await api.cycleWindowPresentation();expect(native.regions[native.regions.length-1]).toMatchObject({width:52,height:52});
  const count=native.regions.length;await vi.advanceTimersByTimeAsync(300);expect(native.regions.length).toBe(count);
 }finally{window.matchMedia=media;vi.useRealTimers();}
});
