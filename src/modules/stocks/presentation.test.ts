import {expect,it} from "vitest";
import {dailyChange,signed,stockChart,stockTone} from "./presentation";
import type {StockQuote,IntradayTrend} from "./types";
const quote=(price:number):StockQuote=>({market:'sh',stockCode:'600089',stockName:'test',price,prevClose:10,open:10,high:10.1,low:9.9,changeAmount:0,changePct:0,timestamp:'2026-11-04 10:01:30',isSuspended:false,volume:0,turnover:0});
it("derives daily colors and cents from the current price and previous close",()=>{
 expect(dailyChange(quote(10.05))?.tier).toBe('up');expect(signed(dailyChange(quote(10.05))!.amount)).toBe('+0.05');
 expect(dailyChange(quote(9.99))?.tier).toBe('down');expect(signed(dailyChange(quote(9.99))!.amount)).toBe('-0.01');
 expect(dailyChange(quote(10))?.tier).toBe('flat');expect(signed(-0.0001)).toBe('0.00');
 expect(dailyChange({...quote(0),isSuspended:true})).toBeNull();
});
it("keeps real minute history and uses the current quote only for the live tail",()=>{
 const trend:IntradayTrend={symbol:'sh600089',date:'2026-11-04',prevClose:10,points:[{timestamp:'2026-11-04 09:30:00',price:10.1},{timestamp:'2026-11-04 10:01:00',price:10.06}]};
 const chart=stockChart(quote(10.05),trend);
 expect(chart.sourceLabel).toBe('腾讯当日分钟分时');expect(chart.samples).toHaveLength(3);
 expect(dailyChange(quote(10.05))?.tier).toBe('up'); // the tail can fall while the day stays red
 expect(stockChart({...quote(10.05),timestamp:'2026-11-04 09:59:00'},trend).samples).toHaveLength(2);
 const fallback=stockChart(quote(10.05),{...trend,date:'2026-11-03'},[{timestamp:'2026-11-03 15:00:00',price:20}]);
 expect(fallback.samples).toHaveLength(1);expect(fallback.sourceLabel).toContain('非全天');
});


it("uses accessible red and green tones that continuously deepen up to three percent",()=>{
 expect(stockTone(.01).direction).toBe('up');expect(stockTone(-.01).direction).toBe('down');
 expect(stockTone(1.5)).toEqual({direction:'up',intensity:.5,style:{'--stock-color':'#ab302b','--stock-background':'#fff4f3'}});
 expect(stockTone(-1.5)).toEqual({direction:'down',intensity:.5,style:{'--stock-color':'#156c4a','--stock-background':'#f0faf5'}});
 expect(stockTone(3)).toEqual(stockTone(30));expect(stockTone(-3)).toEqual(stockTone(-30));
 expect(stockTone(.5).intensity).toBeCloseTo(1/6);expect(stockTone(1).intensity).toBeCloseTo(1/3);
 expect(stockTone(.5).style['--stock-color']).not.toBe(stockTone(1).style['--stock-color']);
 expect(stockTone(3).style['--stock-color']).toBe('#a62520');
 expect(stockTone(-3).style['--stock-color']).toBe('#10613f');
});
it("keeps zero, missing and non-finite change neutral without opacity",()=>{
 const neutral=stockTone(0);
 expect(neutral).toEqual({direction:'flat',intensity:0,style:{'--stock-color':'#596477','--stock-background':'#f4f5f7'}});
 for(const missing of [null,NaN,Infinity,-Infinity])expect(stockTone(missing)).toEqual(neutral);
 expect(dailyChange({...quote(10.2),isSuspended:true})).toBeNull();
 expect(stockTone(dailyChange({...quote(10.2),isSuspended:true})?.pct??null)).toEqual(neutral);
});
function luminance(hex:string){
 const channels=hex.slice(1).match(/../g)!.map(channel=>{
  const s=parseInt(channel,16)/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;
 });
 return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;
}
function contrast(ink:string,background:string){
 const a=luminance(ink),b=luminance(background);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
}
it("preserves at least 4.5:1 text contrast through every color step and subtle background",()=>{
 for(let step=-300;step<=300;step++){
  const tone=stockTone(step/100);
  for(const background of ['#ffffff','#f4f8ff',tone.style['--stock-background']]){
   expect(contrast(tone.style['--stock-color'],background)).toBeGreaterThanOrEqual(4.5);
  }
 }
});
