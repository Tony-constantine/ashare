import {sparklineGeometry,type SparklineData} from "./sparklineGeometry";
export default function Sparkline({label,...data}:SparklineData&{label:string}) {
  const chart=sparklineGeometry(data);
  if(!chart)return <span className="sparkline-empty" title="暂无足够分时点">—</span>;
  const first=chart.points[0];const last=chart.points[chart.points.length-1];
  const description=`${label} · ${data.sourceLabel??"近期采样（非全天分时）"} · ${first.timestamp.slice(5,16)}–${last.timestamp.slice(11,16)} · ${first.price.toFixed(2)} → ${last.price.toFixed(2)} · 昨收 ${data.prevClose?.toFixed(2)??"—"}`;
  return <svg className="sparkline" viewBox="0 0 64 30" role="img" aria-label={description}>
    <title>{description}</title>
    <path d="M2 15H62" stroke="var(--ink-soft)" strokeDasharray="2 2" opacity="0.35"/>
    <polyline points={chart.path} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"/>
  </svg>;
}
