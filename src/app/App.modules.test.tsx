// @vitest-environment jsdom
import {act, type ReactNode} from "react";
import {createRoot, type Root} from "react-dom/client";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import App from "./App";
import {resizeWindow,onWindowLayout,cycleWindowPresentation} from "./window";
import {cycleDisplayedStock} from "../modules/stocks/stockSelection";
vi.mock("../modules/stocks/stockSelection",async importOriginal=>({...await importOriginal<typeof import("../modules/stocks/stockSelection")>(),cycleDisplayedStock:vi.fn()}));
const shortcuts=vi.hoisted(()=>({cycle:null as null|(()=>void),visibility:null as null|((visible:boolean)=>void),cycleStock:null as null|(()=>void),cyclePresentation:null as null|(()=>void)}));
vi.mock("./shortcuts",()=>({installShortcutEvents:vi.fn(async(cycle:()=>void,visibility:(visible:boolean)=>void,cycleStock:()=>void,cyclePresentation:()=>void)=>{
 shortcuts.cycle=cycle;shortcuts.visibility=visibility;shortcuts.cycleStock=cycleStock;shortcuts.cyclePresentation=cyclePresentation;return ()=>{shortcuts.cycle=null;shortcuts.visibility=null;shortcuts.cycleStock=null;shortcuts.cyclePresentation=null;};
})}));

// Exercise the real module hooks: Codex owns a countdown effect/state, stocks
// reads quote contexts. Their hook lists must never share an OrbButton instance.
vi.mock("./registry",async importOriginal=>{
  const registry=await importOriginal<typeof import("./registry")>();
  const {codexModule}=await import("../modules/codex/module");
  const {stocksModule}=await import("../modules/stocks/module");
  const modules=[
    {...codexModule,Panel:()=> <div>Quota details</div>},
    {...stocksModule,Panel:()=> <div>Stock details</div>},
  ];
  return {...registry,getModules:()=>modules};
});
vi.mock("../modules/codex/CodexContext",()=>({
  useCodex:()=>({snapshot:null,refreshFailed:false}),CodexProvider:({children}:{children:ReactNode})=>children,
}));
vi.mock("../modules/stocks/StocksContext",()=>({
  useStocks:()=>({quotes:[],watch:[],history:{},error:null}),StocksProvider:({children}:{children:ReactNode})=>children,
}));
vi.mock("./GlobalContext",()=>({useGlobal:()=>({language:"zh",alwaysOnTop:true,setLanguage:vi.fn(),toggleAlwaysOnTop:vi.fn()})}));
vi.mock("./window",()=>({setWindowModule:vi.fn(),cycleWindowPresentation:vi.fn().mockResolvedValue(undefined),setWindowPresentation:vi.fn().mockResolvedValue(undefined),setWindowAlwaysVisible:vi.fn().mockResolvedValue(undefined),detachWindow:vi.fn().mockResolvedValue(undefined),WINDOW_NOTICE_EVENT:"ashare:window-notice",cancelWindowMotion:vi.fn(),COLLAPSED_SIZE:{width:264,height:166},configureWindowCanvas:vi.fn(),onWindowLayout:vi.fn(()=>()=>{}),
  resizeWindow:vi.fn().mockResolvedValue(undefined),restoreSavedPosition:vi.fn().mockResolvedValue(null),
  installEdgeSnap:vi.fn().mockResolvedValue(null),readPointerState:vi.fn().mockResolvedValue(undefined),startNativeDrag:vi.fn().mockResolvedValue(null)}));
vi.mock("./activity",()=>({markAttention:vi.fn(),installNativeVisibilitySync:vi.fn().mockResolvedValue(null)}));
let host:HTMLDivElement;let root:Root;
beforeEach(()=>{
  vi.useFakeTimers();Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  localStorage.clear();host=document.createElement("div");document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();});
for(const start of ["codex","stocks"]) {
  it(`keeps the real module hooks valid when switching repeatedly from ${start}`,async()=>{
    localStorage.setItem("ashare-codex:active-module:v1",start);
    await act(async()=>root.render(<App/>));
    await act(async()=>host.querySelector<HTMLButtonElement>(".app-orb")!.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true})));
    for(let cycle=0;cycle<3;cycle++) {
      for(const label of ["自选行情","Codex 额度"]) {
        await act(async()=>host.querySelector<HTMLButtonElement>(`.module-tab[aria-label="${label}"]`)!.click());
        expect(host.querySelector(".is-expanded")).not.toBeNull();
        expect(host.querySelector(".app-card")?.textContent).toContain(label==="自选行情"?"Stock details":"Quota details");
        expect(host.querySelector(".app-orb")).not.toBeNull();
      }
      await act(async()=>{vi.advanceTimersByTime(15_000);});
    }
  });
}

it("uses one fixed expanded frame so manual tab switching cannot move the header",async()=>{
 await act(async()=>root.render(<App/>));
 for(const label of ["自选行情","Codex 额度","自选行情"]) {
  await act(async()=>host.querySelector<HTMLButtonElement>('.app-orb')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
  await act(async()=>host.querySelector<HTMLButtonElement>(`.module-tab[aria-label="${label}"]`)!.click());
  expect((host.querySelector('.app-card') as HTMLElement).style.height).toBe('300px');
  expect(resizeWindow).toHaveBeenLastCalledWith({width:360,height:300});
 }
});
it("cycles compact modules with a compact hit region and queues rapid global shortcut presses",async()=>{
 await act(async()=>root.render(<App/>));
 expect(host.querySelector('.interaction-zone')?.getAttribute('data-module')).toBe('codex');
 await act(async()=>shortcuts.cycle!());
 expect(host.querySelector('.interaction-zone')?.getAttribute('data-module')).toBe('stocks');
 expect(host.querySelector('.is-compact')).not.toBeNull();expect(resizeWindow).toHaveBeenLastCalledWith({width:264,height:166});
 await act(async()=>{shortcuts.cycle!();shortcuts.cycle!();shortcuts.cycle!();});
 expect(host.querySelector('.interaction-zone')?.getAttribute('data-module')).toBe('codex');
});
it("cycles a hidden panel without reopening or letting blur collapse it",async()=>{
 await act(async()=>root.render(<App/>));
 await act(async()=>host.querySelector<HTMLButtonElement>('.app-orb')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
 await act(async()=>{window.dispatchEvent(new Event('blur'));shortcuts.visibility!(false);shortcuts.cycle!();});
 await act(async()=>{vi.advanceTimersByTime(1_000);});
 expect(host.querySelector('.is-expanded')).not.toBeNull();expect(host.querySelector('.interaction-zone')?.getAttribute('data-module')).toBe('stocks');
 await act(async()=>shortcuts.visibility!(true));
 expect(host.querySelector('.is-expanded')).not.toBeNull();
 expect(resizeWindow).toHaveBeenLastCalledWith({width:360,height:300});
});

it("cycles stock content only in the stocks panel without expanding, resizing or fetching",async()=>{
 await act(async()=>root.render(<App/>));
 vi.mocked(cycleDisplayedStock).mockClear();vi.mocked(resizeWindow).mockClear();
 await act(async()=>shortcuts.cycleStock!());
 expect(cycleDisplayedStock).not.toHaveBeenCalled();expect(resizeWindow).not.toHaveBeenCalled();
 await act(async()=>shortcuts.cycle!());
 vi.mocked(resizeWindow).mockClear();
 await act(async()=>shortcuts.cycleStock!());
 expect(cycleDisplayedStock).toHaveBeenCalledTimes(1);expect(resizeWindow).not.toHaveBeenCalled();
 expect(host.querySelector('.is-compact')).not.toBeNull();
 expect(host.querySelector('.interaction-zone')?.getAttribute('data-module')).toBe('stocks');
});
it("cycles hidden stock content without reopening the native window or changing the detail state",async()=>{
 localStorage.setItem('ashare-codex:active-module:v1','stocks');
 await act(async()=>root.render(<App/>));
 await act(async()=>host.querySelector<HTMLButtonElement>('.app-orb')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
 vi.mocked(cycleDisplayedStock).mockClear();vi.mocked(resizeWindow).mockClear();
 await act(async()=>{shortcuts.visibility!(false);shortcuts.cycleStock!();vi.advanceTimersByTime(1200);});
 expect(cycleDisplayedStock).toHaveBeenCalledTimes(1);expect(resizeWindow).not.toHaveBeenCalled();
 expect(host.querySelector('.is-expanded')).not.toBeNull();
});
it("offers only mini and overview card presentations",async()=>{
 await act(async()=>root.render(<App/>));
 await act(async()=>host.querySelector('.interaction-zone')!.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true})));
 expect([...host.querySelectorAll('[role="menuitemradio"]')].map(item=>item.textContent)).toEqual(['迷你球','概览卡']);
 expect(host.textContent).not.toContain('信息胶囊');
});

it("keeps notification text off the 52px mini and reveals it in expanded details",async()=>{
 await act(async()=>root.render(<App/>));
 const publish=vi.mocked(onWindowLayout).mock.calls[vi.mocked(onWindowLayout).mock.calls.length-1][0];
 await act(async()=>{
  publish({bounds:{x:0,y:0,width:360,height:300},compact:{x:154,y:124,width:52,height:52},detail:{x:0,y:0,width:360,height:300},insets:{top:124,right:154,bottom:124,left:154},scale:1,docked:true,attachment:'screen'});
  window.dispatchEvent(new CustomEvent('ashare:window-notice',{detail:'按住卡片拖动，松手确认新位置'}));
 });
 expect(host.querySelector('.window-notice')).toBeNull();
 expect(host.querySelector('.window-notice-sr')?.textContent).toContain('按住卡片拖动');
 await act(async()=>host.querySelector<HTMLButtonElement>('.app-orb')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
 expect(host.querySelector('.window-notice')?.textContent).toContain('按住卡片拖动');
});

it("uses Alt+S to change the compact shape without switching modules or stock selection",async()=>{
 await act(async()=>root.render(<App/>));
 vi.mocked(cycleWindowPresentation).mockClear();vi.mocked(cycleDisplayedStock).mockClear();
 expect(shortcuts.cyclePresentation).toBeTypeOf('function');
 await act(async()=>shortcuts.cyclePresentation!());
 await act(async()=>vi.advanceTimersByTime(300));
 expect(cycleWindowPresentation).toHaveBeenCalledTimes(1);expect(cycleDisplayedStock).not.toHaveBeenCalled();
 expect(host.querySelector('.interaction-zone')?.getAttribute('data-module')).toBe('codex');
 expect(host.querySelector('.is-compact')).not.toBeNull();
});
it("folds expanded detail to show the Alt+S shape and remains hidden when hidden",async()=>{
 await act(async()=>root.render(<App/>));
 await act(async()=>host.querySelector<HTMLButtonElement>('.app-orb')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
 expect(host.querySelector('.is-expanded')).not.toBeNull();
 expect(shortcuts.cyclePresentation).toBeTypeOf('function');
 await act(async()=>{shortcuts.visibility!(false);shortcuts.cyclePresentation!();});
 await act(async()=>vi.advanceTimersByTime(300));
 expect(host.querySelector('.is-compact')).not.toBeNull();
 expect(host.querySelector('.interaction-zone')?.getAttribute('data-module')).toBe('codex');
 await act(async()=>shortcuts.visibility!(true));
 expect(host.querySelector('.is-compact')).not.toBeNull();
});
it("renders a free-floating mini with the same mini content as an attached one",async()=>{
 await act(async()=>root.render(<App/>));
 const publish=vi.mocked(onWindowLayout).mock.calls[vi.mocked(onWindowLayout).mock.calls.length-1][0];
 await act(async()=>publish({bounds:{x:0,y:0,width:360,height:300},compact:{x:154,y:124,width:52,height:52},detail:{x:0,y:0,width:360,height:300},insets:{top:124,right:154,bottom:124,left:154},scale:1,docked:false,presentation:'mini',attachment:'free'}));
 expect(host.querySelector('.dock-mini-quota')).not.toBeNull();
 expect(host.querySelector('.compact-heading')).toBeNull();
 expect(host.querySelector('.interaction-zone')?.getAttribute('data-attachment')).toBe('free');
});
