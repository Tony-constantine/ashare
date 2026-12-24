import type {CSSProperties} from "react";
import type {StockQuote,IntradayTrend} from "./types";
import type {PricePoint,SparklineData} from "../../shared/sparklineGeometry";
export function dailyChange(quote?:StockQuote){
  if(!quote||quote.isSuspended||quote.price<=0||quote.prevClose<=0||!Number.isFinite(quote.price)||!Number.isFinite(quote.prevClose))return null;
  const amount=Math.round((quote.price-quote.prevClose)*100)/100;
  return {amount,pct:amount/quote.prevClose*100,tier:amount>0?"up" as const:amount<0?"down" as const:"flat" as const};
}
export interface StockTone {
  direction:"up"|"down"|"flat";
  /** Absolute daily percentage, normalized to the full tone at 3%. */
  intensity:number;
  style:CSSProperties & {"--stock-color":string;"--stock-background":string};
}

function mixTone(from:string,to:string,intensity:number):string {
  return "#"+[1,3,5].map(offset=>{
    const start=parseInt(from.slice(offset,offset+2),16);
    const end=parseInt(to.slice(offset,offset+2),16);
    return Math.round(start+(end-start)*intensity).toString(16).padStart(2,"0");
  }).join("");
}

/** Readable price colors; tint never reduces the opacity of numeric text. */
export function stockTone(pct:number|null):StockTone {
  if(pct===null||!Number.isFinite(pct)||pct===0){
    return {direction:"flat",intensity:0,style:{"--stock-color":"#596477","--stock-background":"#f4f5f7"}};
  }
  const intensity=Math.min(Math.abs(pct)/3,1);
  const up=pct>0;
  return {direction:up?"up":"down",intensity,style:{
    "--stock-color":mixTone(up?"#b03a35":"#1a7654",up?"#a62520":"#10613f",intensity),
    "--stock-background":mixTone(up?"#fff8f7":"#f5fcf8",up?"#fff0ef":"#ebf7f1",intensity),
  }};
}

export function signed(value:number):string {return `${value>0?"+":""}${(Math.abs(value)<.005?0:value).toFixed(2)}`;}
export function stockChart(quote:StockQuote|undefined,trend:IntradayTrend|undefined,history:PricePoint[]=[]):SparklineData {
  const date=quote?.timestamp.slice(0,10);
  const full=!!trend&&trend.date===date;
  let samples=full?trend.points:history.filter(point=>point.timestamp.slice(0,10)===date);
  // Fresh quotes extend the live tail; older snapshots cannot overwrite newer minute points.
  if(quote&&quote.price>0&&(!samples.length||quote.timestamp>=samples[samples.length-1].timestamp)){
    samples=[...samples.filter(point=>point.timestamp!==quote.timestamp),{timestamp:quote.timestamp,price:quote.price}];
  }
  return {samples,prevClose:quote?.prevClose??trend?.prevClose,high:quote?.high,low:quote?.low,
    sourceLabel:full?"腾讯当日分钟分时":"近期采样（非全天分时）"};
}
