// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import DockedMetric from "./DockedMetric";
import type { OrbMetric } from "./registry";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const quota: OrbMetric = {
  value: "", label: "Codex 额度，悬停展开", tier: "blue",
  ring: { percent: 78, label: "4:38 后重置" }, rows: [{ name: "一周剩余", value: "29%" }],
  reset: { label: "周重置", at: "11/12 19:50", timezone: "北京时间" },
};
it("keeps the circular summary to two allowance values while retaining reset details for accessibility", async () => {
  await act(async () => root.render(<DockedMetric metric={quota} moduleId="codex" />));
  expect(host.textContent).toBe("78%周29%");
  const accessibleLabel = host.querySelector('.dock-mini-quota,[role="img"]')?.getAttribute("aria-label");
  expect(accessibleLabel).toContain("5 小时剩余 78%，一周剩余 29%");
  expect(accessibleLabel).toContain("4:38 后重置");
  expect(accessibleLabel).toContain("周重置 11/12 19:50 北京时间");
});
it("keeps unavailable quota explicit rather than fabricating a percentage", async () => {
  await act(async () => root.render(<DockedMetric metric={{ ...quota, ring: { percent: null, label: "重置时间未知" }, rows: [] }} moduleId="codex" />));
  expect(host.textContent).toBe("—周—");
  expect(host.textContent).not.toContain("NaN");
  expect(host.querySelector('.dock-mini-quota,[role="img"]')?.getAttribute("aria-label")).toContain("重置时间未知");
});
for (const [tier, price, change] of [["up", "18.91", "+2.16%"], ["down", "11.06", "-1.43%"]] as const) {
  it("shows the first watched stock with its current " + tier + " direction", async () => {
    const metric: OrbMetric = { value: "", tier: "blue", label: "自选行情，悬停展开", rows: [
      { name: "特变电工", value: price, change, tier }, { name: "第二只股票", value: "999.00" },
    ] };
    await act(async () => root.render(<DockedMetric metric={metric} moduleId="stocks" />));
    expect(host.textContent).toBe("特变电工" + price + change);
    expect(host.querySelector(".dock-mini-stock-values")?.classList.contains("dock-mini-" + tier)).toBe(true);
    expect(host.querySelector('.dock-mini-quota,[role="img"]')?.getAttribute("aria-label")).toBe("特变电工，" + price + "，" + change);
  });
}
it("changes the docked quote direction when the latest price turns from rising to falling", async () => {
  const metric: OrbMetric = { value: "", tier: "blue", label: "自选行情", rows: [{ name: "中国西电", value: "11.30", change: "+0.71%", tier: "up" }] };
  await act(async () => root.render(<DockedMetric metric={metric} moduleId="stocks" />));
  expect(host.textContent).toContain("+0.71%");
  await act(async () => root.render(<DockedMetric metric={{ ...metric, rows: [{ name: "中国西电", value: "11.06", change: "-1.43%", tier: "down" }] }} moduleId="stocks" />));
  expect(host.textContent).toBe("中国西电11.06-1.43%");
  expect(host.querySelector(".dock-mini-down")).not.toBeNull();
  expect(host.querySelector(".dock-mini-up")).toBeNull();
});
it("renders an explicit empty state instead of a stale stock quote", async () => {
  await act(async () => root.render(<DockedMetric metric={null} moduleId="stocks" />));
  expect(host.textContent).toBe("暂无行情");
  expect(host.querySelector('.dock-mini-quota,[role="img"]')?.getAttribute("aria-label")).toContain("暂无自选行情");
});

it("keeps mini quota priorities legible without cramming reset timestamps into visible copy",async()=>{
 await act(async()=>root.render(<DockedMetric metric={quota} moduleId="codex"/>));
  expect(host.querySelector('.quota-ring-value')?.textContent).toBe('78%');
 expect(host.querySelector('.quota-ring-svg')?.getAttribute('aria-hidden')).toBe('true');
 expect(host.querySelector('.dock-mini-week')?.textContent).toBe('周29%');
 expect(host.textContent).not.toContain('11/12');
 expect(host.querySelector('.dock-mini-quota,[role="img"]')?.getAttribute('aria-label')).toContain('4:38 后重置');
});
it("shows retained stock values with an explicit failed-refresh status and the real previous update time",async()=>{
 const metric:OrbMetric={value:'',tier:'blue',label:'自选行情',rows:[{name:'非常长的股票名称公司股份',value:'11.06',change:'-1.43%',tier:'down'}],
  dataStatus:{error:'行情源超时',lastUpdated:Date.parse('2026-11-06T14:59:00+08:00')}};
 await act(async()=>root.render(<DockedMetric metric={metric} moduleId="stocks"/>));
 expect(host.querySelector('.dock-mini-stock-name')?.textContent).toBe('非常长的股票名称公司股份');
 expect(host.querySelector('.dock-mini-stock-values strong')?.textContent).toBe('11.06');
 expect(host.querySelector('.dock-mini-down')).not.toBeNull();
 const summary=host.querySelector('.dock-mini-quota,[role="img"]');
 const label=summary?.getAttribute('aria-label');
 expect(label).toContain('刷新失败');
 expect(label).toContain('行情源超时');
 expect(label).toContain('上次更新');
 expect(label).toContain('14:59:00');
 expect(summary?.getAttribute('title')).toBe(label);
});
it("does not present missing or cached data as live success and retains real refresh status in accessible text",async()=>{
 await act(async()=>root.render(<DockedMetric metric={{...quota,dataStatus:{}}} moduleId="codex"/>));
 expect(host.querySelector('.dock-mini-quota,[role="img"]')?.getAttribute('aria-label')).toContain('等待数据，暂无成功更新时间');
 await act(async()=>root.render(<DockedMetric metric={{...quota,dataStatus:{isCached:true,lastUpdated:123456}}} moduleId="codex"/>));
 const cached=host.querySelector('.dock-mini-quota,[role="img"]')?.getAttribute('aria-label');
 expect(cached).toContain('缓存，上次更新');
 expect(cached).not.toContain('已更新');
 await act(async()=>root.render(<DockedMetric metric={{...quota,dataStatus:{refreshing:true,isCached:true}}} moduleId="codex"/>));
 expect(host.querySelector('.dock-mini-quota,[role="img"]')?.getAttribute('aria-label')).toContain('更新中，暂无成功更新时间');
 await act(async()=>root.render(<DockedMetric metric={{...quota,dataStatus:{refreshing:true}}} moduleId="codex"/>));
 expect(host.querySelector('.dock-mini-quota,[role="img"]')?.getAttribute('aria-label')).toContain('更新中，暂无成功更新时间');
 await act(async()=>root.render(<DockedMetric metric={{...quota,dataStatus:{lastUpdated:Date.parse('2026-11-06T14:59:00+08:00')}}} moduleId="codex"/>));
 const summary=host.querySelector('.dock-mini-quota,[role="img"]');
 expect(summary?.getAttribute('aria-label')).toContain('已更新，上次更新');
 expect(summary?.getAttribute('aria-label')).toContain('14:59:00');
 expect(summary?.getAttribute('title')).toBe(summary?.getAttribute('aria-label'));
});
it("uses English labels without manufacturing missing metrics",async()=>{
 await act(async()=>root.render(<DockedMetric metric={{...quota,label:'Codex quota',ring:{percent:null,label:'Reset time unknown'},rows:[]}} moduleId="codex"/>));
 expect(host.querySelector('.dock-mini-quota,[role="img"]')?.getAttribute('aria-label')).toContain('5-hour remaining —');
 expect(host.querySelector('.quota-ring-value')?.textContent).toBe('—');
 expect(host.querySelector('.dock-mini-week')?.textContent).toBe('W —');
});
it("provides a readable empty mini stock state rather than a fabricated quote",async()=>{
 await act(async()=>root.render(<DockedMetric metric={null} moduleId="stocks"/>));
 expect(host.querySelector('.dock-mini-empty')?.textContent).toBe('暂无行情');
 expect(host.querySelector('.quota-ring-value')).toBeNull();
});

for (const moduleId of ["codex", "stocks"]) {
 it("keeps " + moduleId + " mini free of status dots while retaining update details in its title", async () => {
  const metric: OrbMetric = moduleId === "codex" ? quota : {
   value: "", tier: "blue", label: "自选行情", rows: [{name:"特变电工",value:"18.91",change:"+2.16%",tier:"up"}],
  };
  await act(async()=>root.render(<DockedMetric metric={{...metric,dataStatus:{isCached:true,lastUpdated:Date.parse('2026-11-06T14:59:00+08:00'),marketState:'休市'}}} moduleId={moduleId}/>));
  expect(host.querySelector('.dock-data-status, .dock-data-dot')).toBeNull();
  const summary=host.querySelector('.dock-mini-quota,[role="img"]');
  expect(summary?.getAttribute('title')).toBe(summary?.getAttribute('aria-label'));
  expect(summary?.getAttribute('title')).toContain('缓存，上次更新');
  expect(summary?.getAttribute('title')).toContain('14:59:00');
  expect(summary?.getAttribute('title')).toContain('市场状态：休市');
  expect(host.textContent).toBe(moduleId === "codex" ? '78%周29%' : '特变电工18.91+2.16%');
 });
}
it("shows zero quota with an invisible progress layer and the retained track",async()=>{
 await act(async()=>root.render(<DockedMetric metric={{...quota,ring:{percent:0,label:'等待重置'}}} moduleId="codex"/>));
 expect(host.querySelectorAll('.ring-track')).toHaveLength(1);
 expect(Array.from(host.querySelectorAll('.ring-prog')).every(node=>node.getAttribute('opacity')==='0')).toBe(true);
 expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0');
 expect(host.textContent).toBe('0%周29%');
});
it("keeps full quota visible with unique gradient references",async()=>{
 await act(async()=>root.render(<DockedMetric metric={{...quota,ring:{percent:100,label:'等待重置'}}} moduleId="codex"/>));
 expect(host.querySelectorAll('.ring-prog')).toHaveLength(2);
 expect(host.querySelector('.ring-prog')?.getAttribute('stroke-dashoffset')).toBe('0');
 expect(host.textContent).toBe('100%周29%');
 expect(host.querySelector('.quota-ring')?.getAttribute('data-variant')).toBe('orb');
 expect((host.querySelector('.quota-ring') as HTMLElement).style.width).toBe('52px');
 expect(host.querySelector('.ring-prog')?.getAttribute('stroke-width')).toBe('3.64');
 expect(Number(host.querySelector('.ring-prog')?.getAttribute('r'))).toBeCloseTo(21.84);
});
for (const [percent,band] of [[78,'ocean'],[74,'cyan'],[50,'cyan'],[49,'amber'],[25,'amber'],[24,'red'],[0,'red'],[null,'unknown'],[NaN,'unknown'],[100,'ocean']] as const) {
 it('uses percent band '+band+' for mini quota '+percent,async()=>{
  await act(async()=>root.render(<DockedMetric metric={{...quota,ring:{percent,label:'等待重置'}}} moduleId="codex"/>));
  expect(host.querySelector('.quota-ring')?.getAttribute('data-band')).toBe(band);
  expect(host.querySelector('.dock-mini-week')?.textContent).toBe('周29%');
 });
}
it('derives both palette bands directly from percent independently of backend health',async()=>{
 await act(async()=>root.render(<DockedMetric metric={{...quota,ring:{percent:35,label:'等待重置',health:'critical'},rows:[{name:'一周剩余',value:'29%',health:'healthy'}]}} moduleId="codex"/>));
 expect(host.querySelector('.quota-ring')?.getAttribute('data-band')).toBe('amber');
 expect(host.querySelector('.dock-mini-week')?.getAttribute('data-band')).toBe('amber');
 expect(host.textContent).toBe('35%周29%');
});
it('keeps invalid weekly quota copy neutral',async()=>{
 for (const value of ['29 unavailable','NaN%','101%','-1%','%']) {
  await act(async()=>root.render(<DockedMetric metric={{...quota,rows:[{name:'一周剩余',value}]}} moduleId="codex"/>));
  expect(host.querySelector('.dock-mini-week')?.getAttribute('data-band')).toBe('unknown');
  expect(host.querySelector('.quota-ring')?.getAttribute('data-band')).toBe('ocean');
 }
});
it('updates stock color intensity without restarting entry motion on each quote tick',async()=>{
 const metric:OrbMetric={value:'',tier:'up',label:'自选行情',rows:[{key:'sh600089',name:'特变电工',value:'18.91',change:'+0.01%',changePct:0.01,tier:'up'}]};
 await act(async()=>root.render(<DockedMetric metric={metric} moduleId="stocks"/>));
 const initial=host.querySelector<HTMLElement>('.dock-mini-stock');
 const initialColor=initial?.style.getPropertyValue('--stock-color');
 const initialIntensity=Number(initial?.getAttribute('data-change-intensity'));
 expect(initialColor).toBeTruthy();
 await act(async()=>root.render(<DockedMetric metric={{...metric,rows:[{...metric.rows![0],value:'19.11',change:'+3.00%',changePct:3}]}} moduleId="stocks"/>));
 const updated=host.querySelector<HTMLElement>('.dock-mini-stock');
 expect(updated).toBe(initial);
 expect(updated?.style.getPropertyValue('--stock-color')).not.toBe(initialColor);
 expect(Number(updated?.getAttribute('data-change-intensity'))).toBeGreaterThan(initialIntensity);
 expect(host.textContent).toBe('特变电工19.11+3.00%');
 await act(async()=>root.render(<DockedMetric metric={{...metric,rows:[{key:'sz000001',name:'平安银行',value:'11.06',change:'-1.43%',changePct:-1.43,tier:'down'}]}} moduleId="stocks"/>));
 expect(host.querySelector('.dock-mini-stock')).not.toBe(initial);
 expect(host.querySelector('.dock-mini-down')).not.toBeNull();
 expect(host.textContent).toBe('平安银行11.06-1.43%');
});

for (const [tier, change] of [["up", "+2.16%"], ["down", "-1.43%"], ["flat", "0.00%"], ["unknown", "—"]] as const) {
 it('keeps the ' + tier + ' mini badge separate from the unmodified name and price',async()=>{
  const metric:OrbMetric={value:'',tier:'blue',label:'自选行情',rows:[{name:'特变电工',value:'18.91',change,tier}]};
  await act(async()=>root.render(<DockedMetric metric={metric} moduleId="stocks"/>));
  const values=host.querySelector('.dock-mini-stock-values')!;
  expect([...values.children].map(child=>child.tagName)).toEqual(['STRONG','SPAN']);
  expect(values.querySelector('strong')?.textContent).toBe('18.91');
  expect(values.lastElementChild?.classList.contains('dock-mini-change-pill')).toBe(true);
  expect(values.lastElementChild?.textContent).toBe(change);
  expect(host.querySelector('.dock-mini-stock-name')?.textContent).toBe('特变电工');
  expect(host.textContent).toBe('特变电工18.91'+change);
  expect(host.querySelector('.dock-mini-stock')?.getAttribute('aria-label')).toBe('特变电工，18.91，'+change);
 });
}

for (const language of ['zh','en'] as const) {
 for (const weekly of ['0%','25%','75%','100%']) {
  it('wraps the '+language+' weekly '+weekly+' label as one badge copy while preserving its full value',async()=>{
   const zh=language==='zh';
   await act(async()=>root.render(<DockedMetric metric={{...quota,label:zh?'Codex 额度':'Codex quota',rows:[{name:zh?'一周剩余':'Weekly remaining',value:weekly}]}} moduleId="codex"/>));
   const badge=host.querySelector('.dock-mini-week')!;
   expect(badge.childNodes).toHaveLength(1);
   expect(badge.firstElementChild?.className).toBe('dock-mini-week-copy');
   expect(badge.textContent).toBe((zh?'周':'W ')+weekly);
   expect(host.querySelector('.quota-ring-value')?.textContent).toBe('78%');
   expect(host.querySelector('.dock-mini-quota')?.getAttribute('aria-label')).toContain((zh?'一周剩余 ': 'weekly remaining ')+weekly);
   expect(badge.querySelector('button,[tabindex]')).toBeNull();
  });
 }
}

it('retains the complete stock move for accessibility when the mini badge text is long',async()=>{
 const change='+12345.67%';
 const metric:OrbMetric={value:'',tier:'blue',label:'自选行情',rows:[{name:'非常长的股票名称',value:'99999.99',change,tier:'up'}]};
 await act(async()=>root.render(<DockedMetric metric={metric} moduleId="stocks"/>));
 expect(host.querySelector('.dock-mini-change-pill')?.textContent).toBe(change);
 expect(host.querySelector('.dock-mini-stock')?.getAttribute('aria-label')).toBe('非常长的股票名称，99999.99，'+change);
 expect(host.querySelector('.dock-mini-stock')?.getAttribute('title')).toContain(change);
 expect(host.querySelector('.dock-mini-stock-values strong')?.textContent).toBe('99999.99');
});
