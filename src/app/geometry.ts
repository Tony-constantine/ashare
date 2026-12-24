export interface Rect { x: number; y: number; width: number; height: number }
export interface Insets { top: number; right: number; bottom: number; left: number }
const clamp = (value: number, start: number, end: number) => Math.max(start, Math.min(value, Math.max(start, end)));
/** Keep the compact card's center unless a work-area boundary prevents it. */
export function centeredBounds(anchor: Rect, size: {width: number; height: number}, area: Rect): Rect {
  return { ...size,
    x: Math.round(clamp(anchor.x + (anchor.width-size.width)/2, area.x, area.x+area.width-size.width)),
    y: Math.round(clamp(anchor.y + (anchor.height-size.height)/2, area.y, area.y+area.height-size.height)),
  };
}
export function revealInsets(anchor: Rect, bounds: Rect, scale: number): Insets {
  const left=clamp(anchor.x-bounds.x,0,bounds.width-anchor.width);
  const top=clamp(anchor.y-bounds.y,0,bounds.height-anchor.height);
  return {left:left/scale,top:top/scale,right:Math.max(0,bounds.width-anchor.width-left)/scale,bottom:Math.max(0,bounds.height-anchor.height-top)/scale};
}

export interface CanvasLayout {
  bounds: Rect;
  compact: Rect;
  detail: Rect;
  insets: Insets;
  scale: number;
  /** Attached cards use the dedicated small information strip. */
  docked?: boolean;
  dockRevision?: number;
  presentation?: import("./settings").Presentation;
  attachment?: "free"|"screen"|"window";
  hostTitle?: string;
  hostId?:string;
  alwaysVisible?: boolean;
}
/** All coordinates inside the canvas are logical; the canvas bounds are physical. */
export function planCanvas(anchor: Rect, canvasSize: {width:number;height:number}, detailSize: {width:number;height:number}, area: Rect, scale=1): CanvasLayout {
  const bounds=centeredBounds(anchor,{width:Math.round(canvasSize.width*scale),height:Math.round(canvasSize.height*scale)},area);
  const detail=centeredBounds(anchor,{width:Math.round(detailSize.width*scale),height:Math.round(detailSize.height*scale)},area);
  const local=(rect:Rect):Rect=>({x:(rect.x-bounds.x)/scale,y:(rect.y-bounds.y)/scale,width:rect.width/scale,height:rect.height/scale});
  return {bounds,compact:local(anchor),detail:local(detail),insets:revealInsets(anchor,detail,scale),scale};
}
