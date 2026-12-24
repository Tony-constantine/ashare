// @vitest-environment jsdom
import {act} from "react";
import {createRoot,type Root} from "react-dom/client";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import type {CodexUsageSnapshot} from "./types";
import CodexPanel from "./CodexPanel";
const state=vi.hoisted(()=>({language:'zh' as 'zh'|'en',snapshot:null as CodexUsageSnapshot|null,refreshing:false,refreshFailed:false}));
vi.mock("../../app/GlobalContext",()=>({useGlobal:()=>({language:state.language})}));
vi.mock("./CodexContext",()=>({useCodex:()=>({...state,refresh:vi.fn()})}));
let host:HTMLDivElement;let root:Root;
const quota={remainingPercent:94,usedPercent:6,resetsAt:'2026-11-07T12:00:00Z',resetDurationSeconds:18000,health:'healthy' as const};
function snapshot():CodexUsageSnapshot{return {schemaVersion:1,providerId:'codex',plan:null,fiveHour:quota,weekly:{...quota,remainingPercent:58,resetDurationSeconds:604800},authenticated:true,fetchedAt:'2026-11-07T08:30:00Z',lastSuccessfulFetchAt:'2026-11-07T08:15:00Z',isCached:false,sourceDescription:'CLI',consumptionState:'unknown',availableResets:null,warnings:[]};}
beforeEach(()=>{Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});state.language='zh';state.snapshot=snapshot();state.refreshing=false;state.refreshFailed=false;host=document.createElement('div');root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());});
it('shows the actual last successful time in Beijing time in the existing balance-to-footer space',async()=>{
 await act(async()=>root.render(<CodexPanel/>));
 const status=host.querySelector('.codex-update-status');
 expect(status?.textContent).toBe('最近成功更新：11/07 16:15 北京时间');
 expect(host.querySelector('.balance-row')?.nextElementSibling).toBe(status);
 expect(status?.nextElementSibling).toBe(host.querySelector('.card-footer'));
 expect(host.querySelector('.card-footer')?.children).toHaveLength(3);
 expect(host.querySelector('.balance-row .refresh-log-trigger')).not.toBeNull();
 expect(host.querySelector('.primary-metric')?.textContent).toBe('94%');
});
it('keeps a refresh failure separate from quota health and preserves the last successful time',async()=>{
 state.snapshot={...snapshot(),isCached:true};state.refreshFailed=true;
 await act(async()=>root.render(<CodexPanel/>));
 const status=host.querySelector('.codex-update-status');
 expect(status?.textContent).toContain('刷新失败，保留上次结果');
 expect(status?.textContent).toContain('11/07 16:15 北京时间');
 expect(status?.textContent).toContain('缓存');
 expect(host.querySelector('.health-healthy')?.textContent).toBe('健康');
 expect(host.querySelector('.primary-metric')?.textContent).toBe('94%');
});
it('does not treat an attempt timestamp or invalid success timestamp as a successful update',async()=>{
 state.snapshot={...snapshot(),lastSuccessfulFetchAt:'not-a-date'};
 await act(async()=>root.render(<CodexPanel/>));
 expect(host.querySelector('.codex-update-status')?.textContent).toBe('尚无成功更新');
 expect(host.querySelector('.codex-update-status')?.textContent).not.toContain('16:30');
});
it('keeps the no-snapshot path explicit while a first refresh is pending',async()=>{
 state.snapshot=null;state.refreshing=true;
 await act(async()=>root.render(<CodexPanel/>));
 expect(host.querySelector('.codex-update-status')?.textContent).toBe('尚无成功更新');
 expect(host.querySelector('.reset-time')?.textContent).toContain('读取');
});
it('localizes successful cached data without changing the timezone',async()=>{
 state.language='en';state.snapshot={...snapshot(),isCached:true};
 await act(async()=>root.render(<CodexPanel/>));
 expect(host.querySelector('.codex-update-status')?.textContent).toContain('Last successful update: 07/11, 16:15 UTC+8');
 expect(host.querySelector('.codex-update-status')?.textContent).toContain('cached');
});

for(const [remaining,health] of [[100,'healthy'],[50,'healthy'],[49,'warning'],[10,'warning'],[9,'critical'],[0,'exhausted']] as const){
 it('uses '+health+' visual state for '+remaining+'% without changing the real progress',async()=>{
  state.snapshot={...snapshot(),fiveHour:{...quota,remainingPercent:remaining,usedPercent:100-remaining,health}};
  await act(async()=>root.render(<CodexPanel/>));
  expect(host.querySelector('.progress-row')?.getAttribute('data-health')).toBe(health);
  expect(host.querySelector('.primary-metric')?.getAttribute('data-health')).toBe(health);
  expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe(String(remaining));
  expect(host.querySelectorAll('.quota-bar-progress')).toHaveLength(2);
  expect(host.querySelector('.quota-bar-svg')?.getAttribute('data-band')).toBe(remaining>=75?'ocean':remaining>=50?'cyan':remaining>=25?'amber':'red');
  expect((host.querySelector('.quota-bar-progress') as SVGElement).style.transform).toBe('scaleX('+remaining/100+')');
 });
}
it('keeps unavailable quota neutral rather than using an exhausted warning',async()=>{
 state.snapshot=null;await act(async()=>root.render(<CodexPanel/>));
 expect(host.querySelector('.progress-row')?.getAttribute('data-health')).toBe('unknown');
 expect(host.querySelector('[role="progressbar"]')?.hasAttribute('aria-valuenow')).toBe(false);
});
