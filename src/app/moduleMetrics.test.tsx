// @vitest-environment jsdom
import {act} from "react";
import {createRoot,type Root} from "react-dom/client";
import {beforeEach,afterEach,expect,it,vi} from "vitest";
import type {OrbMetric} from "./registry";
import type {CodexUsageSnapshot} from "../modules/codex/types";
import {codexModule} from "../modules/codex/module";
import {cycleDisplayedStock} from "../modules/stocks/stockSelection";
import type {StockQuote,WatchStock} from "../modules/stocks/types";
import {stocksModule} from "../modules/stocks/module";
const state=vi.hoisted(()=>({codex:{snapshot:null as CodexUsageSnapshot|null,refreshing:false,refreshFailed:false},stocks:{quotes:[] as StockQuote[],watch:[] as WatchStock[],history:{},trends:{},error:null as string|null,refreshing:false,lastUpdated:null as number|null,phase:null as {phase:string;isPolling:boolean}|null}}));
vi.mock("./GlobalContext",()=>({useGlobal:()=>({language:'zh'})}));
vi.mock("../modules/codex/CodexContext",()=>({useCodex:()=>state.codex,CodexProvider:()=>null}));
vi.mock("../modules/stocks/StocksContext",()=>({useStocks:()=>state.stocks,StocksProvider:()=>null}));
vi.mock("../modules/codex/CodexPanel",()=>({default:()=>null}));
vi.mock("../modules/stocks/StocksPanel",()=>({default:()=>null}));
let root:Root;let host:HTMLDivElement;let metric:OrbMetric|null=null;
function Capture({module}:{module:typeof codexModule}){metric=module.useOrbMetric();return null;}
beforeEach(()=>{Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});state.codex={snapshot:null,refreshing:false,refreshFailed:false};state.stocks.quotes=[];state.stocks.watch=[];state.stocks.error=null;state.stocks.refreshing=false;state.stocks.lastUpdated=null;state.stocks.phase=null;host=document.createElement('div');root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());});
it('maps Codex cached refresh failure and last successful timestamp without changing its quota',async()=>{
 const bucket={remainingPercent:94,usedPercent:6,resetsAt:null,resetDurationSeconds:null,health:'healthy' as const};
 state.codex.snapshot={schemaVersion:1,providerId:'codex',plan:null,fiveHour:bucket,weekly:{...bucket,remainingPercent:58},authenticated:true,fetchedAt:'2026-11-07T08:00:00Z',lastSuccessfulFetchAt:'2026-11-07T07:00:00Z',isCached:true,sourceDescription:'CLI',consumptionState:'unknown',availableResets:null,warnings:[]};
 state.codex.refreshFailed=true;
 await act(async()=>root.render(<Capture key="codex" module={codexModule}/>));
 expect(metric?.ring?.percent).toBe(94);
 expect(metric?.dataStatus).toEqual(expect.objectContaining({refreshing:false,isCached:true,lastUpdated:Date.parse('2026-11-07T07:00:00Z')}));
 expect(metric?.dataStatus?.error).toContain('刷新失败');
 state.codex.refreshFailed=false;state.codex.refreshing=true;
 await act(async()=>root.render(<Capture key="codex" module={codexModule}/>));
 expect(metric?.dataStatus?.refreshing).toBe(true);expect(metric?.dataStatus?.error).toBeNull();
});
it('does not synthesize a successful Codex fetch timestamp from an attempt or missing snapshot',async()=>{
 await act(async()=>root.render(<Capture key="codex" module={codexModule}/>));
 expect(metric?.dataStatus?.lastUpdated).toBeNull();
});
it('maps stock provider time, refresh error and closed-market state independently of price direction',async()=>{
 state.stocks.error='quote unavailable';state.stocks.lastUpdated=Date.parse('2026-11-06T06:59:00Z');state.stocks.phase={phase:'closed',isPolling:false};
 await act(async()=>root.render(<Capture key="stocks" module={stocksModule}/>));
 expect(metric?.dataStatus).toEqual(expect.objectContaining({refreshing:false,error:'quote unavailable',lastUpdated:Date.parse('2026-11-06T06:59:00Z'),marketState:'closed'}));
 state.stocks.error=null;state.stocks.refreshing=true;
 await act(async()=>root.render(<Capture key="stocks" module={stocksModule}/>));
 expect(metric?.dataStatus?.refreshing).toBe(true);expect(metric?.dataStatus?.error).toBeNull();
});

it('rotates all watchlist metrics and retains the selected stock while current price and color update',async()=>{
 state.stocks.watch=['甲','乙','丙','丁'].map((stockName,index)=>({id:index,stockCode:String(index),market:'sh',stockName,groupName:'',sortOrder:index,createdAt:'',updatedAt:''}));
 state.stocks.quotes=state.stocks.watch.map(item=>({stockCode:item.stockCode,market:item.market,stockName:item.stockName,price:11,prevClose:10,open:10,high:11,low:10,changeAmount:1,changePct:10,volume:1,turnover:1,timestamp:'',isSuspended:false}));
 await act(async()=>root.render(<Capture key="stocks" module={stocksModule}/>));
 expect(metric?.rows?.map(row=>row.name)).toEqual(['甲','乙','丙']);
 for(const name of ['乙','丙','丁']){await act(async()=>cycleDisplayedStock());expect(metric?.rows?.[0]?.name).toBe(name);}
 expect(metric?.rows?.[0]?.tier).toBe('up');
 state.stocks.quotes=state.stocks.quotes.map(quote=>quote.stockName==='丁'?{...quote,price:9,changeAmount:-1,changePct:-10}:quote);
 await act(async()=>root.render(<Capture key="stocks" module={stocksModule}/>));
 expect(metric?.rows?.[0]).toEqual(expect.objectContaining({name:'丁',value:'9.00',change:'-10.00%',tier:'down'}));
 await act(async()=>root.render(<Capture key="codex" module={codexModule}/>));
 await act(async()=>root.render(<Capture key="stocks" module={stocksModule}/>));
 expect(metric?.rows?.[0]?.name).toBe('丁');
 await act(async()=>cycleDisplayedStock());expect(metric?.rows?.[0]?.name).toBe('甲');
});

it('carries normalized quota health independently for five-hour and weekly displays',async()=>{
 const bucket={remainingPercent:5,usedPercent:95,resetsAt:null,resetDurationSeconds:null,health:'critical' as const};
 state.codex.snapshot={schemaVersion:1,providerId:'codex',plan:null,fiveHour:bucket,weekly:{...bucket,remainingPercent:27,health:'warning'},authenticated:true,fetchedAt:'2026-11-07T08:00:00Z',lastSuccessfulFetchAt:null,isCached:false,sourceDescription:'CLI',consumptionState:'unknown',availableResets:null,warnings:[]};
 await act(async()=>root.render(<Capture key="codex" module={codexModule}/>));
 expect(metric?.ring).toEqual(expect.objectContaining({percent:5,health:'critical'}));
 expect(metric?.rows?.[0]).toEqual(expect.objectContaining({value:'27%',health:'warning'}));
 state.codex.snapshot={...state.codex.snapshot,authenticated:false};
 await act(async()=>root.render(<Capture key="codex" module={codexModule}/>));
 expect(metric?.ring?.health).toBe('unknown');expect(metric?.ring?.percent).toBeNull();
});
