// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import StocksPanel from "../modules/stocks/StocksPanel";
import { resizeWindow, startNativeDrag, readPointerState, onWindowLayout,setWindowPresentation,setWindowAlwaysVisible,WINDOW_NOTICE_EVENT,recoverWindowFromAttachment } from "./window";
import {installShortcutEvents} from "./shortcuts";

vi.mock("./registry", () => ({ getModules: () => [{
  id: "codex", displayName: () => "Codex", icon: () => null,
  cardSize: { width: 360, height: 300 }, Panel: () => <div>Quota details<input aria-label="Stock code"/></div>,
  useOrbMetric: () => ({value: "67", tier: "blue", label: "Codex quota", heading: "Codex",
    ring: { percent: 67, label: "5-hour left" }, rows: [{name: "Weekly left", value: "51%"}], note: "Weekly reset 11/05 19:37 UTC+8"}),
}, {
  id: "stocks", displayName: () => "Stocks", icon: () => null,
  cardSize: { width: 360, height: 300 }, Panel: StocksPanel, useOrbMetric: () => null,
}] }));
const stocks = vi.hoisted(() => ({
  watch: [
    { id: 5, market: "sh", stockCode: "600177", stockName: "雅戈尔" },
    { id: 6, market: "sh", stockCode: "601778", stockName: "晶科科技" },
    { id: 3, market: "sh", stockCode: "600519", stockName: "贵州茅台" },
    { id: 4, market: "sz", stockCode: "000001", stockName: "平安银行" },
    { id: 1, market: "sh", stockCode: "600089", stockName: "特变电工" },
    { id: 2, market: "sh", stockCode: "601179", stockName: "中国西电" },
  ],
  quotes: [], history: {}, reorderStocks: vi.fn(),
}));
vi.mock("../modules/stocks/StocksContext", () => ({ useStocks: () => stocks }));
vi.mock("./GlobalContext", () => ({useGlobal: () => ({language: "en", alwaysOnTop: true, setLanguage: vi.fn(), toggleAlwaysOnTop: vi.fn()})}));
vi.mock("./window", () => ({recoverWindowFromAttachment:vi.fn().mockResolvedValue(undefined),setWindowModule:vi.fn(),setWindowPresentation:vi.fn().mockResolvedValue(undefined),setWindowAlwaysVisible:vi.fn().mockResolvedValue(undefined),detachWindow:vi.fn().mockResolvedValue(undefined),WINDOW_NOTICE_EVENT:"ashare:window-notice",cancelWindowMotion:vi.fn(),COLLAPSED_SIZE: {width:264,height:166}, configureWindowCanvas:vi.fn(), onWindowLayout:vi.fn(()=>()=>{}), resizeWindow: vi.fn().mockResolvedValue(undefined),
  restoreSavedPosition: vi.fn().mockResolvedValue(null), installEdgeSnap: vi.fn().mockResolvedValue(null), readPointerState:vi.fn().mockResolvedValue(undefined), startNativeDrag: vi.fn().mockResolvedValue(null)}));
vi.mock("./activity", () => ({markAttention: vi.fn(), installNativeVisibilitySync: vi.fn().mockResolvedValue(null)}));
vi.mock("./shortcuts",()=>({installShortcutEvents:vi.fn().mockResolvedValue(()=>{})}));
let host: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  vi.useFakeTimers();
  Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT: true});
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<App />));
});
afterEach(async () => {await act(async () => root.unmount()); host.remove(); localStorage.clear(); vi.useRealTimers();});
function pointer(element: Element, type: string, relatedTarget: EventTarget | null = null) {
  const event = new MouseEvent(type, {bubbles:true, relatedTarget});
  Object.defineProperty(event, "pointerType", {value:"mouse"});
  element.dispatchEvent(event);
}
async function tick(ms: number) {await act(async () => {vi.advanceTimersByTime(ms);});}
async function hoverOpen() {
  await act(async () => pointer(host.querySelector(".app-orb")!, "pointerover"));
  await tick(351);
  expect(host.querySelector(".is-expanded")).not.toBeNull();
}
it("clears the bound shell immediately when Alt+Q recovers and keeps the chosen mini presentation",async()=>{
 const layoutCalls=vi.mocked(onWindowLayout).mock.calls;
 const listener=layoutCalls[layoutCalls.length-1][0];
 const base={bounds:{x:0,y:0,width:360,height:300},compact:{x:0,y:124,width:52,height:52},detail:{x:0,y:0,width:360,height:300},insets:{left:0,right:308,top:124,bottom:124},scale:1};
 await act(async()=>listener({...base,docked:true,dockRevision:1,presentation:'mini',attachment:'window',hostId:'host'}));
 await tick(900);await hoverOpen();
 vi.mocked(recoverWindowFromAttachment).mockResolvedValueOnce({...base,docked:false,presentation:'mini',attachment:'free'});
 const shortcutCalls=vi.mocked(installShortcutEvents).mock.calls;
 const recover=shortcutCalls[shortcutCalls.length-1][4]!;
 await act(async()=>recover());
 expect(recoverWindowFromAttachment).toHaveBeenCalled();
 expect(host.querySelector('.is-expanded')).toBeNull();expect(host.querySelector('.is-docked')).toBeNull();
 expect(host.querySelector('.interaction-zone')?.getAttribute('data-attachment')).toBe('free');
 expect(host.querySelector('.app-orb.is-dock-chip')).not.toBeNull();
});
it("opens on hover and collapses after leaving the entire card", async () => {
  expect(host.querySelector('.is-morphing')).toBeNull();
  await hoverOpen();
  expect(host.querySelector('.is-morphing')).not.toBeNull();
  await act(async () => pointer(host.querySelector(".app-card")!, "pointerout", document.body));
  await tick(450);
  expect(host.querySelector('.is-morphing')).not.toBeNull();
  await tick(250);
  expect(host.querySelector(".is-expanded")).toBeNull();
  expect(host.querySelector('.is-morphing')).toBeNull();
  expect(host.querySelector(".app-orb")).not.toBeNull();
});
it("cancels collapse when the pointer returns before the delay", async () => {
  await hoverOpen();
  await act(async () => pointer(host.querySelector(".app-card")!, "pointerout", document.body));
  await tick(200);
  await act(async () => pointer(host.querySelector(".app-card")!, "pointerover", document.body));
  await tick(700);
  expect(host.querySelector(".is-expanded")).not.toBeNull();
});
it("does not collapse when moving between controls inside the card", async () => {
  await hoverOpen();
  const buttons = host.querySelectorAll("button");
  await act(async () => pointer(buttons[0], "pointerout", buttons[1]));
  await tick(700);
  expect(host.querySelector(".is-expanded")).not.toBeNull();
});
it("renders the primary quota as a progress ring and weekly quota as supporting text", () => {
  expect(host.querySelector(".quota-ring")).not.toBeNull();
  expect(host.querySelector(".quota-ring-value")?.textContent).toContain("67");
  expect(host.querySelector(".compact-weekly")?.textContent).toContain("51%");
});

it("can immediately hover open again after automatic collapse", async () => {
  await hoverOpen();
  await act(async () => pointer(host.querySelector(".app-card")!, "pointerout", document.body));
  await tick(700);
  await hoverOpen();
});

it("keeps the compact card visible until native resize completes", async () => {
  let finish!: () => void;
  vi.mocked(resizeWindow).mockImplementationOnce(() => new Promise<undefined>(resolve => {finish=()=>resolve(undefined);}));
  await act(async () => pointer(host.querySelector(".app-orb")!,"pointerover"));
  await tick(351);
  expect(host.querySelector(".app-orb")).not.toBeNull();
  expect(host.querySelector(".is-expanded")).toBeNull();
  await act(async () => finish());
  expect(host.querySelector(".is-expanded")).not.toBeNull();
});

it("does not reopen after the pointer leaves during a slow native resize", async () => {
  let finish!: () => void;
  vi.mocked(resizeWindow).mockImplementationOnce(() => new Promise<undefined>(resolve => {finish=()=>resolve(undefined);}));
  await act(async () => pointer(host.querySelector(".app-orb")!,"pointerover"));
  await tick(351);
  await act(async () => pointer(host.querySelector(".app-orb")!,"pointerout",document.body));
  await act(async () => finish());
  expect(host.querySelector(".is-expanded")).toBeNull();
  expect(host.querySelector(".app-orb")).not.toBeNull();
});
it("performs one native resize for an ordinary hover expansion", async () => {
  vi.mocked(resizeWindow).mockClear();
  await hoverOpen();
  expect(resizeWindow).toHaveBeenCalledTimes(1);
});

it("retains both content trees and one shared surface throughout transitions",async()=>{
 const compact=host.querySelector(".app-orb");
 const detail=host.querySelector(".app-card");
 const surface=host.querySelector(".morph-surface");
 expect(surface).not.toBeNull();
 for(let i=0;i<3;i++) {
  await hoverOpen();
  await act(async()=>pointer(host.querySelector(".app-card")!,"pointerout",document.body));
  await tick(700);
  expect(host.querySelector(".app-orb")).toBe(compact);
  expect(host.querySelector(".app-card")).toBe(detail);
  expect(host.querySelectorAll(".morph-surface")).toHaveLength(1);
  expect(host.querySelector(".morph-surface")).toBe(surface);
 }
});
it("reverses a collapse without remounting or replaying an entrance animation",async()=>{
 await hoverOpen();const card=host.querySelector(".app-card");
 await act(async()=>pointer(card!,"pointerout",document.body));
 await tick(450);
 await act(async()=>pointer(card!,"pointerover",document.body));
 await tick(400);
 expect(host.querySelector(".is-expanded")).not.toBeNull();expect(host.querySelector(".app-card")).toBe(card);
});

it("restores the expanded input region when the pointer returns during a slow close acknowledgement",async()=>{
 await hoverOpen();
 let finish!:()=>void;
 vi.mocked(resizeWindow).mockImplementationOnce(()=>new Promise<undefined>(resolve=>{finish=()=>resolve(undefined);}));
 await act(async()=>pointer(host.querySelector(".app-card")!,"pointerout",document.body));
 await tick(700);
 await act(async()=>pointer(host.querySelector(".app-card")!,"pointerover",document.body));
 await act(async()=>finish());
 expect(host.querySelector(".is-expanded")).not.toBeNull();
 expect(resizeWindow).toHaveBeenLastCalledWith({width:360,height:300});
});

function down(element:Element){
 const pointerEvent=new MouseEvent("pointerdown",{bubbles:true,button:0,buttons:1});
 Object.defineProperty(pointerEvent,"pointerId",{value:1});element.dispatchEvent(pointerEvent);
 element.dispatchEvent(new MouseEvent("mousedown",{bubbles:true,button:0,buttons:1}));
}
it("keeps an expanded card open throughout a native drag despite blur and synthetic buttonless leave",async()=>{
 await hoverOpen();let finish!:()=>void;
 vi.mocked(startNativeDrag).mockImplementationOnce(()=>new Promise(resolve=>{finish=()=>resolve(undefined);}));
 await act(async()=>{down(host.querySelector('.app-header')!);moveHeld(host.querySelector('.app-header')!);});
 await act(async()=>{pointer(host.querySelector('.app-card')!,'pointerout',document.body);window.dispatchEvent(new Event('blur'));});
 await tick(2_000);
 expect(host.querySelector('.is-expanded')).not.toBeNull();
 await act(async()=>finish());
});
it("cancels a pending automatic collapse as soon as the user presses the card",async()=>{
 await hoverOpen();
 await act(async()=>pointer(host.querySelector('.app-card')!,'pointerout',document.body));
 await tick(200);
 await act(async()=>down(host.querySelector('.app-panel')!));
 await tick(1_000);
 expect(host.querySelector('.is-expanded')).not.toBeNull();
});
it("keeps selection open while held outside and resumes automatic collapse after release",async()=>{
 await hoverOpen();
 await act(async()=>down(host.querySelector('.app-panel')!));
 await act(async()=>{pointer(host.querySelector('.app-card')!,'pointerout',document.body);window.dispatchEvent(new Event('blur'));});
 await tick(1_000);expect(host.querySelector('.is-expanded')).not.toBeNull();
 await act(async()=>window.dispatchEvent(new MouseEvent('pointerup',{bubbles:true,button:0,buttons:0})));
 await tick(1_500);expect(host.querySelector('.is-expanded')).toBeNull();
});

it("preserves the expanded card after a native release inside despite lost DOM release events",async()=>{
 await hoverOpen();let finish!:()=>void;
 vi.mocked(startNativeDrag).mockImplementationOnce(()=>new Promise(resolve=>{finish=()=>resolve({pressed:false,inside:true});}));
 await act(async()=>{down(host.querySelector('.app-header')!);moveHeld(host.querySelector('.app-header')!);});
 await act(async()=>{pointer(host.querySelector('.app-card')!,'pointerout',document.body);window.dispatchEvent(new Event('blur'));});
 await tick(1_000);await act(async()=>finish());await tick(1_500);
 expect(host.querySelector('.is-expanded')).not.toBeNull();
 await act(async()=>pointer(host.querySelector('.app-card')!,'pointerout',document.body));await tick(700);
 expect(host.querySelector('.is-expanded')).toBeNull();
});
it("recovers a missing pointerup from native mouse state after selection ends outside",async()=>{
 await hoverOpen();vi.mocked(readPointerState).mockResolvedValueOnce({pressed:false,inside:false});
 await act(async()=>down(host.querySelector('.app-panel')!));
 await act(async()=>pointer(host.querySelector('.app-card')!,'pointerout',document.body));
 await tick(150);expect(host.querySelector('.is-expanded')).not.toBeNull();
 await tick(1_300);expect(host.querySelector('.is-expanded')).toBeNull();
});

function moveHeld(element:Element,x=35,y=25){
 const event=new MouseEvent("pointermove",{bubbles:true,button:0,buttons:1,clientX:x,clientY:y});
 Object.defineProperty(event,"pointerId",{value:1});element.dispatchEvent(event);
}
async function openStockList() {
  await hoverOpen();
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Stocks"]')!.click());
  const list = host.querySelector<HTMLElement>(".stock-list")!;
  list.getBoundingClientRect = () => new DOMRect(0, 0, 320, 144);
  Object.defineProperties(list, { clientHeight: { value: 144 }, scrollHeight: { value: 72 * stocks.watch.length } });
  list.querySelectorAll<HTMLElement>(".stock-row").forEach((row, index) => {
    row.getBoundingClientRect = () => new DOMRect(0, 72 * index - list.scrollTop, 320, 72);
  });
  vi.mocked(startNativeDrag).mockClear();
  stocks.reorderStocks.mockClear();
  return list;
}

async function stockPointer(target: Element, type: "pointerdown" | "pointermove" | "pointerup", x: number, y: number) {
  await act(async () => {
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", isPrimary: true,
      button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y,
    }));
  });
}

it("keeps a stock drag in the expanded list even when the pointer leaves the card", async () => {
  const list = await openStockList();
  const name = list.querySelector(".stock-row strong")!;
  await stockPointer(name, "pointerdown", 40, 15);
  await stockPointer(name, "pointermove", 40, 90);
  expect(startNativeDrag).not.toHaveBeenCalled();
  expect(list.querySelector(".stock-row.is-dragging")).not.toBeNull();
  await act(async () => pointer(name, "pointerout", document.body));
  await stockPointer(document.body, "pointermove", 400, 180);
  await tick(1_000);
  expect(host.querySelector(".is-expanded")).not.toBeNull();
  expect(startNativeDrag).not.toHaveBeenCalled();
  await stockPointer(document.body, "pointerup", 400, 180);
  expect(stocks.reorderStocks).not.toHaveBeenCalled();
  expect(list.querySelector(".is-dragging")).toBeNull();
});

it("reorders stocks once without disturbing the existing host attachment", async () => {
  const layouts = vi.mocked(onWindowLayout).mock.calls;
  const listener = layouts[layouts.length - 1][0];
  await act(async () => listener({
    bounds: {x:0,y:0,width:360,height:300}, compact: {x:0,y:124,width:52,height:52},
    detail: {x:0,y:0,width:360,height:300}, insets: {left:0,right:308,top:124,bottom:124},
    scale: 1, docked: true, dockRevision: 1, presentation: "mini", attachment: "window", hostId: "host",
  }));
  await tick(900);
  const list = await openStockList();
  const price = list.querySelector(".col-price")!;
  await stockPointer(price, "pointerdown", 160, 36);
  await stockPointer(price, "pointermove", 160, 120);
  expect(stocks.reorderStocks).not.toHaveBeenCalled();
  await stockPointer(price, "pointerup", 160, 120);
  expect(stocks.reorderStocks).toHaveBeenCalledExactlyOnceWith([6, 5, 3, 4, 1, 2]);
  expect(startNativeDrag).not.toHaveBeenCalled();
  expect(host.querySelector(".is-expanded.is-docked")?.getAttribute("data-host-id")).toBe("host");
});

it("scrolls from the last page to the first while holding a chart near the edge", async () => {
  const list = await openStockList();
  list.scrollTop = list.scrollHeight - list.clientHeight;
  const chart = list.querySelector(".stock-row:last-child .row-trend")!;
  await stockPointer(chart, "pointerdown", 32, 108);
  await stockPointer(chart, "pointermove", 32, 4);
  await tick(250);
  expect(list.scrollTop).toBeLessThan(288);
  expect(list.scrollTop).toBeGreaterThan(0);
  await stockPointer(chart, "pointermove", 32, 48);
  const stoppedAt = list.scrollTop;
  await tick(250);
  expect(list.scrollTop).toBe(stoppedAt);
  await stockPointer(chart, "pointermove", 32, 4);
  await tick(1500);
  expect(list.scrollTop).toBe(0);
  expect(stocks.reorderStocks).not.toHaveBeenCalled();
  await stockPointer(chart, "pointerup", 32, 4);
  expect(stocks.reorderStocks).toHaveBeenCalledExactlyOnceWith([2, 5, 6, 3, 4, 1]);
  expect(startNativeDrag).not.toHaveBeenCalled();
});

it.each(["pointercancel", "lostpointercapture", "blur"])("discards a stock preview on %s", async type => {
  const list = await openStockList();
  const row = list.querySelector(".stock-row")!;
  await stockPointer(row, "pointerdown", 40, 36);
  await stockPointer(row, "pointermove", 40, 40);
  expect(list.classList.contains("is-reordering")).toBe(false);
  await stockPointer(row, "pointermove", 40, 41);
  expect(list.classList.contains("is-reordering")).toBe(true);
  await stockPointer(row, "pointermove", 40, 141);
  await tick(150);
  expect(list.scrollTop).toBeGreaterThan(0);
  await act(async () => {
    if (type === "blur") window.dispatchEvent(new Event(type));
    else list.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1 }));
  });
  await stockPointer(row, "pointerup", 40, 141);
  await tick(250);
  expect(list.classList.contains("is-reordering")).toBe(false);
  expect(list.scrollTop).toBe(0);
  expect(stocks.reorderStocks).not.toHaveBeenCalled();
  expect(startNativeDrag).not.toHaveBeenCalled();
});

it("cancels stock sorting with the first Escape and collapses with the next", async () => {
  const list = await openStockList();
  const row = list.querySelector(".stock-row")!;
  const escape = () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); };
  await stockPointer(row, "pointerdown", 40, 36);
  await stockPointer(row, "pointermove", 40, 120);
  expect(list.classList.contains("is-reordering")).toBe(true);
  await act(async () => escape());
  await stockPointer(row, "pointerup", 40, 120);
  await tick(400);
  expect(list.classList.contains("is-reordering")).toBe(false);
  expect(stocks.reorderStocks).not.toHaveBeenCalled();
  expect(host.querySelector(".is-expanded")).not.toBeNull();
  await act(async () => escape());
  await tick(400);
  expect(host.querySelector(".is-expanded")).toBeNull();
});

it.each(["missing release", "hidden", "collapsed"])("aborts an unfinished stock gesture when %s", async reason => {
  const list = await openStockList();
  const row = list.querySelector(".stock-row")!;
  await stockPointer(row, "pointerdown", 40, 36);
  await stockPointer(row, "pointermove", 40, 108);
  const calls = vi.mocked(installShortcutEvents).mock.calls;
  const shortcuts = calls[calls.length - 1];
  if (reason === "missing release") {
    vi.mocked(readPointerState).mockResolvedValueOnce({ pressed: false, inside: true });
    await tick(150);
  } else {
    await act(async () => reason === "hidden" ? shortcuts[1](false) : shortcuts[4]!());
  }
  expect(list.classList.contains("is-reordering")).toBe(false);
  await stockPointer(row, "pointerup", 40, 108);
  expect(stocks.reorderStocks).not.toHaveBeenCalled();
});

it("allows clicks after a stock press interrupts an unfinished window drag", async () => {
  const list = await openStockList();
  let finish!: () => void;
  vi.mocked(startNativeDrag).mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(undefined); }));
  const header = host.querySelector(".app-header")!;
  await act(async () => { down(header); moveHeld(header); });
  await stockPointer(list, "pointerdown", 40, 36);
  await stockPointer(list, "pointerup", 40, 36);
  await act(async () => finish());
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="More"]')!.click());
  expect(host.querySelector('[role="menu"]')).not.toBeNull();
});

it("still starts a native drag from the stock panel header", async () => {
  await openStockList();
  const header = host.querySelector(".app-header")!;
  await act(async () => { down(header); moveHeld(header); });
  expect(startNativeDrag).toHaveBeenCalledTimes(1);
});

it("keeps stock controls out of both reorder and native window drags", async () => {
  const list = await openStockList();
  for (const selector of [".row-remove svg", ".stock-toolbar button", ".stock-refresh"]) {
    const control = host.querySelector(selector)!;
    await stockPointer(control, "pointerdown", 300, 36);
    await stockPointer(control, "pointermove", 300, 120);
    expect(list.querySelector(".is-dragging")).toBeNull();
    await stockPointer(control, "pointerup", 300, 120);
  }
  expect(stocks.reorderStocks).not.toHaveBeenCalled();
  expect(startNativeDrag).not.toHaveBeenCalled();
});

it("can drag quota content after hover expansion instead of selecting its text",async()=>{
 await hoverOpen();vi.mocked(startNativeDrag).mockClear();
 await act(async()=>down(host.querySelector('.app-panel')!.firstElementChild!));
 await act(async()=>moveHeld(host.querySelector('.app-panel')!.firstElementChild!));
 expect(startNativeDrag).toHaveBeenCalledTimes(1);
});
it("keeps button clicks usable but drags and suppresses the click after movement",async()=>{
 await hoverOpen();vi.mocked(startNativeDrag).mockClear();
 const collapse=host.querySelector<HTMLButtonElement>('[title="Collapse"]')!;
 await act(async()=>down(collapse));
 await act(async()=>moveHeld(collapse));
 expect(startNativeDrag).toHaveBeenCalledTimes(1);
 await act(async()=>collapse.click());await tick(400);
 expect(host.querySelector('.is-expanded')).not.toBeNull();
});

it("can drag the compact ring before hovering has time to open it",async()=>{
 vi.mocked(startNativeDrag).mockClear();
 await act(async()=>{pointer(host.querySelector('.app-orb')!,'pointerover');down(host.querySelector('.quota-ring-value')!);moveHeld(host.querySelector('.quota-ring-value')!);});
 expect(startNativeDrag).toHaveBeenCalledTimes(1);await tick(250);
 expect(host.querySelector('.is-expanded')).toBeNull();
});
it("does not turn input editing into window dragging",async()=>{
 await hoverOpen();vi.mocked(startNativeDrag).mockClear();
 await act(async()=>{down(host.querySelector('input')!);moveHeld(host.querySelector('input')!);});
 expect(startNativeDrag).not.toHaveBeenCalled();
});
it("keeps ordinary button clicks after a press without crossing the drag threshold",async()=>{
 await hoverOpen();vi.mocked(startNativeDrag).mockClear();
 const collapse=host.querySelector<HTMLButtonElement>('[title="Collapse"]')!;
 await act(async()=>{down(collapse);window.dispatchEvent(new MouseEvent('pointerup',{bubbles:true}));collapse.click();});
 await tick(400);expect(startNativeDrag).not.toHaveBeenCalled();expect(host.querySelector('.is-expanded')).toBeNull();
});
it("ignores a prior drag completion while a fresh drag is still active",async()=>{
 await hoverOpen();let first!:()=>void,second!:()=>void;
 vi.mocked(startNativeDrag).mockImplementationOnce(()=>new Promise(resolve=>{first=()=>resolve({pressed:false,inside:false});}))
  .mockImplementationOnce(()=>new Promise(resolve=>{second=()=>resolve({pressed:false,inside:true});}));
 const content=host.querySelector('.app-panel')!;
 await act(async()=>{down(content);moveHeld(content);});
 await act(async()=>{down(content);moveHeld(content);first();pointer(content,'pointerout',document.body);window.dispatchEvent(new Event('blur'));});
 await tick(1500);expect(host.querySelector('.is-expanded')).not.toBeNull();
 await act(async()=>second());
});

it("folds an expanded drop into the dock chip, then allows deliberate hover expansion",async()=>{
 await hoverOpen();
 const listener=vi.mocked(onWindowLayout).mock.calls[vi.mocked(onWindowLayout).mock.calls.length-1][0];
 await act(async()=>listener({bounds:{x:0,y:0,width:360,height:300},compact:{x:0,y:124,width:52,height:52},
  detail:{x:0,y:0,width:360,height:300},insets:{left:0,right:308,top:124,bottom:124},scale:1,docked:true}));
 expect(host.querySelector('.is-expanded')).toBeNull();
 expect(host.querySelector('.app-orb.is-dock-chip')).not.toBeNull();
 expect(host.querySelector('.compact-heading')).toBeNull();
 await act(async()=>pointer(host.querySelector('.app-orb')!,'pointerover'));
 await tick(200);expect(host.querySelector('.is-expanded')).toBeNull();
 await tick(850);await hoverOpen();
 expect(host.querySelector('.is-docked.is-expanded')).not.toBeNull();
 // Re-docking a panel that was already attached must also fold it.
 await act(async()=>listener({bounds:{x:0,y:0,width:360,height:300},compact:{x:0,y:124,width:52,height:52},
  detail:{x:0,y:0,width:360,height:300},insets:{left:0,right:308,top:124,bottom:124},scale:1,docked:true,dockRevision:2}));
 expect(host.querySelector('.is-expanded')).toBeNull();
});


it("opens a keyboard-operable appearance menu without dragging and selects card",async()=>{
 await hoverOpen();vi.mocked(startNativeDrag).mockClear();
 const more=host.querySelector<HTMLButtonElement>('[aria-label="More"]');expect(more).not.toBeNull();
 await act(async()=>more!.click());
 const card=host.querySelector<HTMLButtonElement>('[role="menuitemradio"][data-presentation="card"]');expect(card).not.toBeNull();
 await act(async()=>{down(card!);moveHeld(card!);card!.click();});
 expect(startNativeDrag).not.toHaveBeenCalled();expect(setWindowPresentation).toHaveBeenCalledWith('card');
 expect(host.querySelector('[role="menu"]')).toBeNull();
});

it("returns to free overview after the bound host closes even while detail was open",async()=>{
 const listener=vi.mocked(onWindowLayout).mock.calls[vi.mocked(onWindowLayout).mock.calls.length-1][0];
 const base={bounds:{x:0,y:0,width:360,height:300},compact:{x:0,y:124,width:52,height:52},detail:{x:0,y:0,width:360,height:300},insets:{left:0,right:308,top:124,bottom:124},scale:1};
 await act(async()=>listener({...base,docked:true,dockRevision:1,presentation:'mini'}));
 await tick(900);await hoverOpen();
 await act(async()=>listener({...base,compact:{x:48,y:67,width:264,height:166},docked:false,presentation:'card'}));
 expect(host.querySelector('.is-expanded')).toBeNull();expect(host.querySelector('.compact-heading')).not.toBeNull();
});

it("allows a second hover attempt after native detail expansion fails",async()=>{
 vi.mocked(resizeWindow).mockRejectedValueOnce(Error('native failed'));
 await act(async()=>pointer(host.querySelector('.app-orb')!,'pointerover'));
 await tick(250);expect(host.querySelector('.is-expanded')).toBeNull();
 await act(async()=>{pointer(host.querySelector('.app-orb')!,'pointerout',document.body);pointer(host.querySelector('.app-orb')!,'pointerover');});
 await tick(350);expect(host.querySelector('.is-expanded')).not.toBeNull();
});

it("shows the bound-window visibility policy instead of the saved free-floating topmost preference",async()=>{
 const listener=vi.mocked(onWindowLayout).mock.calls[vi.mocked(onWindowLayout).mock.calls.length-1][0];
 await act(async()=>listener({bounds:{x:0,y:0,width:360,height:300},compact:{x:0,y:124,width:52,height:52},
  detail:{x:0,y:0,width:360,height:300},insets:{left:0,right:308,top:124,bottom:124},scale:1,docked:true,presentation:'mini',attachment:'window',alwaysVisible:false}));
 await tick(900);await hoverOpen();
 const pin=host.querySelector<HTMLButtonElement>('[title="Always visible (attached window)"]');
 expect(pin).not.toBeNull();expect(pin?.getAttribute('aria-pressed')).toBe('false');
 await act(async()=>pin!.click());expect(setWindowAlwaysVisible).toHaveBeenCalledWith(true);
});

it("finishes manual collapse when the morph exposes a compact hit target under the pointer",async()=>{
 await hoverOpen();
 await act(async()=>host.querySelector<HTMLButtonElement>('[title="Collapse"]')!.click());
 await tick(150);
 await act(async()=>pointer(host.querySelector('.app-orb')!,'pointerover',document.body));
 await tick(500);
 expect(host.querySelector('.is-expanded')).toBeNull();
 expect(resizeWindow).toHaveBeenLastCalledWith({width:264,height:166});
 await tick(1000);await hoverOpen();
});

async function windowNotice(text:string){
 await act(async()=>window.dispatchEvent(new CustomEvent(WINDOW_NOTICE_EVENT,{detail:text})));
}
async function chooseCardWithFailure(message:string){
 vi.mocked(setWindowPresentation).mockRejectedValueOnce(Error(message));
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="More"]')!.click());
 await act(async()=>host.querySelector<HTMLButtonElement>('[role="menuitemradio"][data-presentation="card"]')!.click());
}
it("limits the appearance menu to mini and card without attachment action or visibility entries",async()=>{
 await hoverOpen();
 await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="More"]')!.click());
 const menu=host.querySelector('[role="menu"]')!;
 expect([...menu.querySelectorAll('button')].map(button=>button.textContent)).toEqual(['Mini','Card']);
 expect(menu.querySelector('[role="menuitem"]')).toBeNull();
 expect(menu.querySelector('[role="menuitemcheckbox"]')).toBeNull();
});
it("automatically removes a transient window notice after five seconds",async()=>{
 await hoverOpen();await windowNotice('Drag the card; release to confirm position');
 expect(host.querySelector('.window-notice')?.textContent).toContain('release to confirm');
 await tick(4999);expect(host.querySelector('.window-notice')).not.toBeNull();
 await tick(2);expect(host.querySelector('.window-notice')).toBeNull();
});
it("renews the full notice lifetime when the same message arrives again",async()=>{
 await hoverOpen();await windowNotice('Host unavailable');await tick(4000);
 await windowNotice('Host unavailable');await tick(1100);
 expect(host.querySelector('.window-notice')?.textContent).toBe('Host unavailable');
 await tick(3901);expect(host.querySelector('.window-notice')).toBeNull();
});
it("automatically removes a locally generated operation failure notice",async()=>{
 await hoverOpen();await chooseCardWithFailure('Presentation update failed');
 expect(host.querySelector('.window-notice')?.textContent).toContain('Presentation update failed');
 await tick(5001);expect(host.querySelector('.window-notice')).toBeNull();
});
it("does not let an earlier event notice timeout clear a newer local operation failure",async()=>{
 await hoverOpen();await windowNotice('Earlier host failure');await tick(4000);
 await chooseCardWithFailure('New presentation failure');await tick(1100);
 expect(host.querySelector('.window-notice')?.textContent).toContain('New presentation failure');
 await tick(3901);expect(host.querySelector('.window-notice')).toBeNull();
});
it("clears the notice when actual dragging starts while a simple press keeps the notice",async()=>{
 await hoverOpen();vi.mocked(startNativeDrag).mockClear();await windowNotice('Drag the card; release to confirm position');
 const content=host.querySelector('.app-panel')!;
 await act(async()=>down(content));
 expect(host.querySelector('.window-notice')).not.toBeNull();
 expect(startNativeDrag).not.toHaveBeenCalled();
 await act(async()=>moveHeld(content));
 expect(startNativeDrag).toHaveBeenCalledTimes(1);
 expect(host.querySelector('.window-notice')).toBeNull();
});

it("carries quota warning color semantics into the overview ring without changing its layout",()=>{
 expect(host.querySelector('.quota-ring')?.getAttribute('data-band')).toBe('cyan');
 expect(host.querySelector('.quota-ring-value')?.textContent).toBe('67%');
 expect(host.querySelectorAll('.ring-prog')).toHaveLength(2);
 expect(Number(host.querySelector('.ring-prog')?.getAttribute('stroke-dashoffset'))).toBeCloseTo(2*Math.PI*43*.33);
});
