// @vitest-environment jsdom
import {act} from "react";
import {createRoot} from "react-dom/client";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import StocksPanel from "./StocksPanel";
const data=vi.hoisted(()=>({price:10.05,isSuspended:false,count:1,manualRefresh:vi.fn(),removeStock:vi.fn(),reorderStocks:vi.fn()}));
vi.mock("../../app/GlobalContext",()=>({useGlobal:()=>({language:'zh'})}));
vi.mock("./StocksContext",()=>({useStocks:()=>({watch:[{id:1,market:'sh',stockCode:'600089',stockName:'特变电工'},...(data.count>1?[{id:2,market:'sz',stockCode:'000001',stockName:'平安银行'}]:[])],quotes:[{market:'sh',stockCode:'600089',stockName:'特变电工',price:data.price,prevClose:10,high:10.1,low:9.9,changePct:-99,isSuspended:data.isSuspended,timestamp:'2026-11-04 10:01:30'}],trends:{sh600089:{symbol:'sh600089',date:'2026-11-04',prevClose:10,points:[{timestamp:'2026-11-04 09:30:00',price:10.1},{timestamp:'2026-11-04 10:01:00',price:10.06}]}},history:{},phase:{isPolling:true},loading:false,refreshing:false,error:null,lastUpdated:'2026-11-04T02:01:30Z',sourceReport:{lastUsedName:'腾讯',sources:[],totalRequests:1,openCircuitSkips:0},manualRefresh:data.manualRefresh,removeStock:data.removeStock,reorderStocks:data.reorderStocks})}));
function matchMedia(reduced:boolean){
 vi.stubGlobal('matchMedia',vi.fn(()=>({matches:reduced,media:'(prefers-reduced-motion: reduce)',addEventListener:vi.fn(),removeEventListener:vi.fn(),addListener:vi.fn(),removeListener:vi.fn()})));
}
const visible=(row:Element,column:string)=>row.querySelector(`${column} [aria-hidden="true"]`)?.textContent;
beforeEach(()=>{data.price=10.05;data.isSuspended=false;data.count=1;vi.clearAllMocks();matchMedia(true);});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
it.each([false, true])("keeps the dragged ID through a quote refresh and cancels if the list changes (%s)", async changed => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  data.count = 2;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<StocksPanel />));
    const list = host.querySelector<HTMLElement>(".stock-list")!;
    const row = host.querySelector<HTMLElement>(".stock-row")!;
    list.getBoundingClientRect = () => new DOMRect(0, 0, 320, 144);
    row.getBoundingClientRect = () => new DOMRect(0, 0, 320, 72);
    const pointer = (type: string, y: number) => act(async () => {
      row.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerId: 1, isPrimary: true, clientX: 90, clientY: y, buttons: type === "pointerup" ? 0 : 1,
      }));
    });
    await pointer("pointerdown", 36);
    await pointer("pointermove", 108);
    data.price = 9.7;
    await act(async () => root.render(<StocksPanel />));
    expect(visible(row, ".col-price")).toBe("9.70");
    expect(row.classList.contains("is-dragging")).toBe(true);
    if (changed) {
      data.count = 1;
      await act(async () => root.render(<StocksPanel />));
      expect(row.classList.contains("is-dragging")).toBe(false);
    }
    await pointer("pointerup", 108);
    if (changed) expect(data.reorderStocks).not.toHaveBeenCalled();
    else expect(data.reorderStocks).toHaveBeenCalledExactlyOnceWith([2, 1]);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("updates price, daily amount, percent and chart color on every new quote",async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  for(const [price,tier,amount,pct] of [[10.05,'up','+0.05','+0.50%'],[9.99,'down','-0.01','-0.10%'],[10,'flat','0.00','0.00%']] as const){
   data.price=price;await act(async()=>root.render(<StocksPanel/>));
   const row=host.querySelector('.stock-row')!;expect(row.classList.contains(`is-${tier}`)).toBe(true);
   expect(visible(row,'.col-price')).toBe(price.toFixed(2));expect(visible(row,'.col-change')).toBe(amount);expect(visible(row,'.col-pct')).toBe(pct);
   expect(row.querySelector('svg.sparkline')?.getAttribute('aria-label')).toContain('腾讯当日分钟分时');
  }
 }finally{await act(async()=>root.unmount());host.remove();}
});

it("deepens actual daily movement and retains the same stock node through quote updates",async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  data.price=10.05;data.isSuspended=false;await act(async()=>root.render(<StocksPanel/>));
  const row=host.querySelector<HTMLElement>('.stock-row')!;
  expect(row.getAttribute('data-change-intensity')).toBe(String(.5/3));
  expect(row.style.getPropertyValue('--stock-color')).toBe('#ae3732');
  expect(visible(row,'.col-pct')).toBe('+0.50%');
  data.price=10.15;await act(async()=>root.render(<StocksPanel/>));
  expect(host.querySelector('.stock-row')).toBe(row);
  expect(row.getAttribute('data-change-intensity')).toBe('0.5');
  expect(row.style.getPropertyValue('--stock-color')).toBe('#ab302b');
  data.price=9.7;await act(async()=>root.render(<StocksPanel/>));
  expect(host.querySelector('.stock-row')).toBe(row);
  expect(row.classList.contains('is-down')).toBe(true);
  expect(row.style.getPropertyValue('--stock-color')).toBe('#10613f');
  expect(row.getAttribute('data-change-intensity')).toBe('1');
  expect(visible(row,'.col-pct')).toBe('-3.00%');
  data.isSuspended=true;await act(async()=>root.render(<StocksPanel/>));
  expect(host.querySelector('.stock-row')).toBe(row);
  expect(row.classList.contains('is-flat')).toBe(true);
  expect(row.style.getPropertyValue('--stock-color')).toBe('#596477');
  expect(visible(row,'.col-pct')).toBe('—');
 }finally{data.isSuspended=false;await act(async()=>root.unmount());host.remove();}
});

it("retains the toolbar, all five row columns, dashed previous close, footer and stagger order",async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});data.count=2;
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<StocksPanel/>));
  expect(host.querySelector('.stock-input')).not.toBeNull();
  expect([...host.querySelectorAll('.stock-toolbar button')].map(button=>button.getAttribute('title'))).toEqual(['添加','导入文件']);
  expect(host.querySelector('.stock-list-header')?.textContent).toBe('名称/代码现价涨跌额涨跌幅');
  expect(host.querySelector('.trend-caption')?.textContent).toBe('当日分时 09:30–15:00 · 虚线为昨收');
  const rows=[...host.querySelectorAll<HTMLElement>('.stock-row')];
  expect(rows).toHaveLength(2);
  expect([...rows[0].children].map(child=>child.className)).toEqual(['col-name','col-price','col-change','col-pct','row-remove']);
  expect(rows[0].querySelector('.col-name strong')?.textContent).toBe('特变电工');
  expect(rows[0].querySelector('.col-name small')?.textContent).toBe('sh600089');
  expect(rows[0].querySelector('svg.sparkline path[stroke-dasharray]')).not.toBeNull();
  expect(rows[0].style.animationDelay).toBe('0ms');expect(rows[1].style.animationDelay).toBe('55ms');
  expect(rows[0].querySelector('.stock-pct-pill')?.textContent).toBe('+0.50%');
  expect(host.querySelector('.phase-dot.live')).not.toBeNull();
  expect(host.querySelector('.footer-phase')?.textContent).toBe('交易中');
  expect(host.querySelector('.footer-source')?.textContent).toBe('腾讯');
  expect(host.querySelector('.footer-time')?.textContent).toBe('10:01:30');
  expect(host.querySelector('.stock-refresh')).not.toBeNull();
  await act(async()=>host.querySelector<HTMLButtonElement>('.stock-refresh')!.click());
  expect(data.manualRefresh).toHaveBeenCalledOnce();
  await act(async()=>rows[0].querySelector<HTMLButtonElement>('.row-remove')!.click());
  expect(data.removeStock).toHaveBeenCalledWith(1);
 }finally{await act(async()=>root.unmount());host.remove();}
});

it("keeps real quote values accessible immediately while visual digits count up",async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});matchMedia(false);
 vi.useFakeTimers();
 vi.stubGlobal('requestAnimationFrame',(callback:FrameRequestCallback)=>setTimeout(()=>callback(performance.now()),16));
 vi.stubGlobal('cancelAnimationFrame',(id:number)=>clearTimeout(id));
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<StocksPanel/>));
  const row=host.querySelector('.stock-row')!;
  expect(row.querySelector('.col-price .stock-number-a11y')?.textContent).toBe('10.05');
  expect(row.querySelector('.col-pct .stock-number-a11y')?.textContent).toBe('+0.50%');
  expect(visible(row,'.col-price')).toBe('0.00');
  await act(async()=>vi.advanceTimersByTime(720));
  expect(visible(row,'.col-price')).toBe('10.05');expect(visible(row,'.col-pct')).toBe('+0.50%');
  data.price=9.7;await act(async()=>root.render(<StocksPanel/>));
  expect(host.querySelector('.stock-row')).toBe(row);
  expect(row.querySelector('.col-pct .stock-number-a11y')?.textContent).toBe('-3.00%');
  expect(visible(row,'.col-price')).toBe('10.05');
  await act(async()=>vi.advanceTimersByTime(720));
  expect(visible(row,'.col-price')).toBe('9.70');expect(visible(row,'.col-pct')).toBe('-3.00%');
 }finally{await act(async()=>root.unmount());host.remove();}
});

it("pulses once for a stocks refresh success without reacting to another module",async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});matchMedia(false);vi.useFakeTimers();
 vi.stubGlobal('requestAnimationFrame',(callback:FrameRequestCallback)=>setTimeout(()=>callback(performance.now()),16));
 vi.stubGlobal('cancelAnimationFrame',(id:number)=>clearTimeout(id));
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 try{
  await act(async()=>root.render(<StocksPanel/>));
  const body=host.querySelector('.stocks-body')!;
  expect(body.classList.contains('is-refresh-pulse')).toBe(false);
  await act(async()=>{
   window.dispatchEvent(new CustomEvent('ashare:refresh-success',{detail:{module:'codex'}}));
   vi.advanceTimersByTime(16);
  });
  expect(body.classList.contains('is-refresh-pulse')).toBe(false);
  await act(async()=>{
   window.dispatchEvent(new CustomEvent('ashare:refresh-success',{detail:{module:'stocks'}}));
   vi.advanceTimersByTime(16);
  });
  expect(body.classList.contains('is-refresh-pulse')).toBe(true);
  await act(async()=>vi.advanceTimersByTime(600));
  expect(body.classList.contains('is-refresh-pulse')).toBe(false);
 }finally{await act(async()=>root.unmount());host.remove();}
});
