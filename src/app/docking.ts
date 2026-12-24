import {centeredBounds,revealInsets,type Rect,type CanvasLayout} from "./geometry";
export interface SnapTarget extends Rect {id:string;title?:string}
export type Dock = {kind:"screen";horizontal:"left"|"right"|null;vertical:"top"|"bottom"|null}
 | {kind:"window";id:string;side:"left"|"right"|"top"|"bottom";offset:number};
export interface SnapResult {rect:Rect;dock:Dock}
type WindowSide=Extract<Dock,{kind:"window"}>["side"];
const right=(r:Rect)=>r.x+r.width;
const bottom=(r:Rect)=>r.y+r.height;
const overlap=(a:number,b:number,c:number,d:number)=>Math.min(b,d)-Math.max(a,c);
export function clampRect(rect:Rect,area:Rect):Rect{
 return {...rect,x:Math.round(Math.max(area.x,Math.min(rect.x,right(area)-rect.width))),
  y:Math.round(Math.max(area.y,Math.min(rect.y,bottom(area)-rect.height)))};
}
export function placeDocked(rect:Rect,dock:Dock,area:Rect,targets:SnapTarget[],scale=1):Rect|null{
 const gap=Math.round(8*scale);let next={...rect};
 if(dock.kind==="screen"){
  if(dock.horizontal)next.x=dock.horizontal==="left"?area.x:right(area)-rect.width;
  if(dock.vertical)next.y=dock.vertical==="top"?area.y:bottom(area)-rect.height;
 }else{
  const target=targets.find(item=>item.id===dock.id);if(!target)return null;
  if(dock.side==="left"||dock.side==="right"){
   next.x=dock.side==="left"?target.x-gap-rect.width:right(target)+gap;next.y=target.y+dock.offset;
   // An edge against a screen boundary still accepts docking on its inside.
   if(next.x<area.x||right(next)>right(area))next.x=dock.side==="left"?target.x+gap:right(target)-gap-rect.width;
  }else{
   next.y=dock.side==="top"?target.y-gap-rect.height:bottom(target)+gap;next.x=target.x+dock.offset;
   if(next.y<area.y||bottom(next)>bottom(area))next.y=dock.side==="top"?target.y+gap:bottom(target)-gap-rect.height;
  }
 }
 return clampRect(next,area);
}
/** Length of the contacted host edge that is not obscured by a higher window. */
function exposedEdge(rect:Rect,target:SnapTarget,side:WindowSide,occluders:SnapTarget[],scale:number):number{
 const alongY=side==="left"||side==="right";
 const start=Math.max(alongY?rect.y:rect.x,alongY?target.y:target.x);
 const end=Math.min(alongY?bottom(rect):right(rect),alongY?bottom(target):right(target));
 if(end<=start)return 0;
 // Sample just inside the host so an adjacent outside window does not hide its edge.
 const coordinate=side==="left"?target.x+scale:side==="right"?right(target)-scale:side==="top"?target.y+scale:bottom(target)-scale;
 let segments:Array<[number,number]>=[[start,end]];
 for(const cover of occluders){
  const crossStart=alongY?cover.x:cover.y,crossEnd=alongY?right(cover):bottom(cover);
  if(coordinate<crossStart||coordinate>crossEnd)continue;
  const coverStart=alongY?cover.y:cover.x,coverEnd=alongY?bottom(cover):right(cover);
  const remaining:Array<[number,number]>=[];
  for(const [a,b] of segments){
   if(coverEnd<=a||coverStart>=b){remaining.push([a,b]);continue;}
   if(coverStart>a)remaining.push([a,coverStart]);
   if(coverEnd<b)remaining.push([coverEnd,b]);
  }
  segments=remaining;if(!segments.length)return 0;
 }
 return segments.reduce((length,[a,b])=>length+b-a,0);
}
/** Accept both precise outside-edge placement and a card dragged across a host edge.
 * A retained candidate has a 40 DIP exit radius; new candidates enter at 20 DIP.
 * Screen priority is retained except where the foreground host shares that edge.
 */
export function findSnap(rect:Rect,area:Rect,targets:SnapTarget[],scale=1,previous:Dock|null=null):SnapResult|null{
 const enter=20*scale,exit=40*scale,gap=Math.round(8*scale);
 const near=(a:number,b:number)=>Math.abs(a-b)<=enter;
 const screenThreshold=(side:WindowSide)=>previous?.kind==="screen"&&
  (previous.horizontal===side||previous.vertical===side)?exit:enter;
 const acrossY=overlap(rect.y,bottom(rect),area.y,bottom(area))>0;
 const acrossX=overlap(rect.x,right(rect),area.x,right(area))>0;
 const horizontal=acrossY&&rect.x<=area.x+screenThreshold("left")&&right(rect)>=area.x?"left":
  acrossY&&right(rect)>=right(area)-screenThreshold("right")&&rect.x<=right(area)?"right":null;
 const vertical=acrossX&&rect.y<=area.y+screenThreshold("top")&&bottom(rect)>=area.y?"top":
  acrossX&&bottom(rect)>=bottom(area)-screenThreshold("bottom")&&rect.y<=bottom(area)?"bottom":null;
 const screenDock:Dock|null=horizontal||vertical?{kind:"screen",horizontal,vertical}:null;
 const screen=screenDock?{dock:screenDock,rect:placeDocked(rect,screenDock,area,targets,scale)!}:null;
 const windowCandidate=(target:SnapTarget,index:number,retained:WindowSide|null=null):SnapResult|null=>{
  let best:SnapResult|null=null;let bestScore=Infinity;
  const options:Array<{side:WindowSide;edge:number;delta:number;inner:number;areaEdge:number}>=[
   {side:"left",edge:target.x,delta:target.x-gap-right(rect),inner:rect.x-target.x-gap,areaEdge:area.x},
   {side:"right",edge:right(target),delta:right(target)+gap-rect.x,inner:right(target)-gap-right(rect),areaEdge:right(area)},
   {side:"top",edge:target.y,delta:target.y-gap-bottom(rect),inner:rect.y-target.y-gap,areaEdge:area.y},
   {side:"bottom",edge:bottom(target),delta:bottom(target)+gap-rect.y,inner:bottom(target)-gap-bottom(rect),areaEdge:bottom(area)},
  ];
  for(const option of options){
   if(retained&&option.side!==retained)continue;
   const threshold=retained?exit:enter;
   const alongY=option.side==="left"||option.side==="right";
   const axisStart=alongY?rect.x:rect.y,axisSize=alongY?rect.width:rect.height;
   const centerDistance=Math.abs(axisStart+axisSize/2-option.edge);
   const captureRadius=Math.min(96*scale,axisSize*.35)+(retained?exit-enter:0);
   const crossing=axisStart<=option.edge&&axisStart+axisSize>=option.edge&&centerDistance<=captureRadius;
   // A maximized host has no outside landing space. Its inside edge is still a
   // real window target; do not silently convert that gesture to a screen dock.
   const sharedEdge=Math.abs(option.edge-option.areaEdge)<=enter;
   const outsideInsufficient=option.side==="left"?target.x-gap-rect.width<area.x:
    option.side==="right"?right(target)+gap+rect.width>right(area):
    option.side==="top"?target.y-gap-rect.height<area.y:bottom(target)+gap+rect.height>bottom(area);
   // placeDocked may have flipped a card inside even when the host is not
   // flush with the screen. Accept that real landing edge for offset changes.
   const distance=Math.min(Math.abs(option.delta),sharedEdge||outsideInsufficient?Math.abs(option.inner):Infinity);
   if(distance>threshold&&!crossing)continue;
   if(exposedEdge(rect,target,option.side,targets.slice(0,index),scale)<24*scale)continue;
   const score=distance<=threshold?distance:centerDistance/captureRadius*threshold;
   if(score>=bestScore)continue;
   let coordinate=alongY?rect.y:rect.x;
   const start=alongY?target.y:target.x;
   const end=alongY?bottom(target)-rect.height:right(target)-rect.width;
   if(near(coordinate,start))coordinate=start;else if(near(coordinate,end))coordinate=end;
   const dock:Dock={kind:"window",id:target.id,side:option.side,offset:coordinate-start};
   const next=placeDocked(rect,dock,area,targets,scale);if(!next)continue;
   best={dock,rect:next};bestScore=score;
  }
  return best;
 };
 if(previous?.kind==="window"){
  const index=targets.findIndex(target=>target.id===previous.id);
  if(index>=0){const retained=windowCandidate(targets[index],index,previous.side);if(retained)return retained;}
 }
 // Native targets arrive front-to-back. A rear window cannot steal a contacted
 // foreground edge just because one of its edges is numerically closer.
 for(let index=0;index<targets.length;index++){
  const target=targets[index],candidate=windowCandidate(target,index);
  if(!candidate)continue;
  if(!screen)return candidate;
  const dock=candidate.dock;
  if(dock.kind==="window"){
   const shared=dock.side==="left"?horizontal==="left"&&near(target.x,area.x):
    dock.side==="right"?horizontal==="right"&&near(right(target),right(area)):
    dock.side==="top"?vertical==="top"&&near(target.y,area.y):vertical==="bottom"&&near(bottom(target),bottom(area));
   if(shared)return candidate;
  }
  return screen;
 }
 return screen;
}

export type Presentation="mini"|"card";
const PRESENTATION_SIZE:Record<Presentation,{width:number;height:number}>={
 mini:{width:52,height:52},card:{width:264,height:166},
};
/** Return logical dimensions; all work-area constraints are physical. */
export function resolvePresentation(preferred:Presentation,_dock:Dock|null,area:Rect,scale=1):{presentation:Presentation;width:number;height:number}{
 const densities:Presentation[]=preferred==="card"?["card","mini"]:["mini"];
 for(const presentation of densities){
  const size=PRESENTATION_SIZE[presentation];
  if(Math.round(size.width*scale)<=area.width&&Math.round(size.height*scale)<=area.height)return {presentation,...size};
 }
 // A work area smaller than a mini is unusual but must not create off-screen
 // hit regions. Keep the mini semantics while bounding its actual logical size.
 return {presentation:"mini",width:Math.max(0,Math.min(52,area.width/scale)),height:Math.max(0,Math.min(52,area.height/scale))};
}

/** Reserve a fixed canvas for both the tiny dock and its expanded detail. */
export function planDockLayout(anchor:Rect,canvasSize:{width:number;height:number},detailSize:{width:number;height:number},
 area:Rect,scale:number,dock:Dock,targets:SnapTarget[]):CanvasLayout{
 const compact=placeDocked(anchor,dock,area,targets,scale)??anchor;
 const detailDimensions={width:Math.round(detailSize.width*scale),height:Math.round(detailSize.height*scale)};
 const canvasDimensions={width:Math.round(canvasSize.width*scale),height:Math.round(canvasSize.height*scale)};
 const centered=centeredBounds(compact,detailDimensions,area);
 // Center the detail along the attached edge; sharing the strip's top/left
 // offset would shift its center after every expanded re-drop.
 const detailDock:Dock=dock.kind==="window"?{...dock,offset:dock.offset+
  ((dock.side==="left"||dock.side==="right")?compact.height-detailDimensions.height:compact.width-detailDimensions.width)/2}:dock;
 let detail=placeDocked({...centered,...detailDimensions},detailDock,area,targets,scale)??centered;
 let bounds=centeredBounds(detail,canvasDimensions,area);
 if(compact.x<bounds.x||compact.y<bounds.y||right(compact)>right(bounds)||bottom(compact)>bottom(bounds)){
  // A chip may fit outside its host while the full panel cannot. Keep the chip
  // reachable and unfold into the available work area instead of clipping it.
  bounds=centeredBounds(compact,canvasDimensions,area);
 }
 detail=clampRect(detail,bounds);
 const local=(rect:Rect)=>({x:(rect.x-bounds.x)/scale,y:(rect.y-bounds.y)/scale,width:rect.width/scale,height:rect.height/scale});
 return {bounds,compact:local(compact),detail:local(detail),insets:revealInsets(compact,detail,scale),scale};
}
