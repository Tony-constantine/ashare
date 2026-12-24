import {useSelectedStockKey} from "./stockSelection";
import {dailyChange,signed,stockChart} from "./presentation";
import { TrendingUp } from "../../shared/Icons";
import {EXPANDED_SIZE} from "../../app/dimensions";
import type { AppModule, OrbMetric } from "../../app/registry";
import { useGlobal } from "../../app/GlobalContext";
import StocksPanel from "./StocksPanel";
import { StocksProvider, useStocks } from "./StocksContext";

function useStocksOrbMetric(): OrbMetric | null {
  const { language } = useGlobal();
  const { quotes, watch, history, trends={}, error, refreshing, lastUpdated, phase } = useStocks();
  const zh = language === "zh";
  const selected=useSelectedStockKey(watch.map(item=>item.market+item.stockCode));
  const selectedIndex=Math.max(0,watch.findIndex(item=>item.market+item.stockCode===selected));
  const displayed=[...watch.slice(selectedIndex),...watch.slice(0,selectedIndex)];
  return {
    value: "", tier: "blue", label: zh ? "自选行情，悬停展开" : "Watchlist, hover to expand",
    dataStatus: {refreshing, error, lastUpdated, marketState: phase?.phase},
    heading: zh ? `自选行情 · ${watch.length}` : `Watchlist · ${watch.length}`,
    note: error ? (zh ? "刷新失败 · 显示上次数据" : "Refresh failed · cached quotes")
      : zh ? `分时走势 · ${watch.length > 3 ? "展开查看全部" : "悬停展开"}` : "Intraday · hover to expand",
    rows: displayed.slice(0, 3).map(item => {
      const quote = quotes.find(q => q.market === item.market && q.stockCode === item.stockCode);
      const change=dailyChange(quote);
      return {key:item.market+item.stockCode,changePct:change?.pct??null,
        name:quote?.stockName||item.stockName,value:quote?quote.price.toFixed(2):"—",
        change:change?`${signed(change.pct)}%`:"—",amount:change?signed(change.amount):"—",tier:change?.tier??"unknown",
        chart:stockChart(quote,trends[item.market+item.stockCode],history[item.market+item.stockCode])};
    }),
  };
}

export const stocksModule: AppModule = {
  id: "stocks",
  displayName: (language) => (language === "zh" ? "自选行情" : "Watchlist"),
  icon: TrendingUp,
  cardSize: EXPANDED_SIZE,
  Provider: StocksProvider,
  Panel: StocksPanel,
  useOrbMetric: useStocksOrbMetric,
};
