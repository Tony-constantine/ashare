export interface PricePoint {timestamp:string;price:number}
export interface SparklineData {samples:PricePoint[];prevClose?:number;high?:number;low?:number;sourceLabel?:string}
/** Trading minutes from 09:30; the 11:30–13:00 break occupies no trading time. */
export function tradingMinute(timestamp:string):number|null {
  const match=timestamp.match(/(?: |T)(\d{2}):(\d{2})/);if(!match)return null;
  const clock=Number(match[1])*60+Number(match[2]);
  if(clock>=570&&clock<=690)return clock-570;
  if(clock>=780&&clock<=900)return clock-660;
  return null;
}
export function sparklineGeometry({samples,prevClose,high,low}:SparklineData){
  const latestDate=samples[samples.length-1]?.timestamp.slice(0,10);
  const byTime=new Map<string,PricePoint>();
  for(const sample of samples)if(sample.timestamp.slice(0,10)===latestDate&&sample.price>0&&Number.isFinite(sample.price)&&tradingMinute(sample.timestamp)!==null)byTime.set(sample.timestamp,sample);
  const points=[...byTime.values()].sort((a,b)=>a.timestamp.localeCompare(b.timestamp));
  if(points.length<2)return null;
  const reference=prevClose&&prevClose>0?prevClose:points[0].price;
  const prices=[...points.map(p=>p.price),high,low].filter((n):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0);
  // A stable symmetric scale around yesterday's close avoids magnifying a 1-cent move.
  const radius=Math.max(reference*.01,...prices.map(price=>Math.abs(price-reference)));
  const segments:PricePoint[][]=[];
  for(const point of points){const group=segments[segments.length-1];
    if(!group||tradingMinute(point.timestamp)!-tradingMinute(group[group.length-1].timestamp)!>3)segments.push([point]);else group.push(point);}
  const coords=(point:PricePoint)=>`${(2+tradingMinute(point.timestamp)!/240*60).toFixed(3)},${(15-(point.price-reference)/radius*12).toFixed(3)}`;
  return {points,segments:segments.map(group=>group.map(coords).join(' ')),baseline:15,path:points.map(point=>`${(2+tradingMinute(point.timestamp)!/240*60).toFixed(3)},${(15-(point.price-reference)/radius*12).toFixed(3)}`).join(' ')};
}
