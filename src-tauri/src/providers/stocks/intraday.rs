use super::{build_agent, china_now, decode_text, is_polling};
use crate::storage::WatchStockRow;
use serde::{Deserialize, Serialize};
use std::{collections::{BTreeMap, HashMap}, io::Read, sync::{Arc, Mutex}, time::{Duration, Instant}};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all="camelCase")]
pub struct PricePoint { pub timestamp:String, pub price:f64 }
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all="camelCase")]
pub struct IntradayTrend { pub symbol:String, pub date:String, pub prev_close:f64, pub points:Vec<PricePoint> }
#[derive(Clone,Default)]
pub struct IntradayState(pub Arc<Mutex<HashMap<String, Instant>>>);

fn due(manual:bool, trading:bool, elapsed:Option<Duration>)->bool {
    (manual || trading) && elapsed.map(|age|age>=Duration::from_secs(if manual {3}else{60})).unwrap_or(true)
}

pub fn fetch(rows:&[WatchStockRow],manual:bool,state:&IntradayState)->Vec<IntradayTrend> {
    let mut attempts=match state.0.lock(){Ok(guard)=>guard,Err(_)=>return vec![]};
    attempts.retain(|symbol,_| rows.iter().any(|row|format!("{}{}",row.market,row.stock_code)==*symbol));
    let agent=build_agent();
    let mut trends=Vec::new();
    for row in rows {
        let symbol=format!("{}{}",row.market,row.stock_code);
        if !due(manual,is_polling(&china_now()),attempts.get(&symbol).map(Instant::elapsed)){continue;}
        // Stamp failures too, so an unavailable minute endpoint is never hammered.
        attempts.insert(symbol.clone(),Instant::now());
        let result=(||->Result<IntradayTrend,String>{
            let response=agent.get(&format!("https://web.ifzq.gtimg.cn/appstock/app/minute/query?code={symbol}"))
                .call().map_err(|e|e.to_string())?;
            let mut bytes=Vec::new();response.into_reader().take(2_000_000).read_to_end(&mut bytes).map_err(|e|e.to_string())?;
            parse(&decode_text(&bytes),&symbol)
        })();
        if let Ok(trend)=result {trends.push(trend);}
    }
    trends
}

pub fn parse(text:&str,symbol:&str)->Result<IntradayTrend,String> {
    let json:serde_json::Value=serde_json::from_str(text).map_err(|e|e.to_string())?;
    if json["code"].as_i64()!=Some(0){return Err("Minute source rejected request".into());}
    let stock=&json["data"][symbol];
    let day=stock["data"]["date"].as_str().ok_or("Missing trading date")?;
    let date=chrono::NaiveDate::parse_from_str(day,"%Y%m%d").map_err(|e|e.to_string())?.to_string();
    let prev_close=stock["qt"][symbol][4].as_str().and_then(|s|s.parse::<f64>().ok()).filter(|n|n.is_finite()&&*n>0.).ok_or("Missing previous close")?;
    let mut points=BTreeMap::new();
    for raw in stock["data"]["data"].as_array().ok_or("Missing minute points")? {
        let Some(line)=raw.as_str() else {continue};
        let mut fields=line.split_whitespace();
        let time=fields.next().unwrap_or("");
        let Some(price)=fields.next().and_then(|p|p.parse::<f64>().ok()).filter(|p|p.is_finite()&&*p>0.) else {continue};
        if time.len()!=4 || !time.bytes().all(|b|b.is_ascii_digit()){continue;}
        let hour=time[..2].parse::<u32>().unwrap_or(24);let minute=time[2..].parse::<u32>().unwrap_or(60);
        let clock=hour*60+minute;
        if minute>=60 || !((570..=690).contains(&clock)||(780..=900).contains(&clock)){continue;}
        points.insert(format!("{date} {:02}:{:02}:00",hour,minute),price);
    }
    if points.is_empty(){return Err("No valid minute prices".into());}
    Ok(IntradayTrend{symbol:symbol.into(),date,prev_close,points:points.into_iter().map(|(timestamp,price)|PricePoint{timestamp,price}).collect()})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn minute_prices_are_sorted_validated_and_keep_their_real_time(){
        let json=serde_json::json!({"code":0,"data":{"sh600089":{"data":{"date":"20261104","data":["0932 18.01 100", "0930 18.09 10","0931 18.02 20","0932 18.00 30","1260 20 1","1200 20 1","0935 NaN 1"]},"qt":{"sh600089":["1","name","600089","18.00","18.00"]}}}});
        let trend=parse(&json.to_string(),"sh600089").unwrap();
        assert_eq!(trend.points.len(),3);assert_eq!(trend.prev_close,18.);
        assert_eq!(trend.points[0].timestamp,"2026-11-04 09:30:00");assert_eq!(trend.points[0].price,18.09);
        assert_eq!(trend.points[2].price,18.);
        assert!(parse("{\"code\":1}","sh600089").is_err());
    }
    #[test]
    fn session_and_cadence_apply_to_all_minute_requests(){
        assert!(!due(false,false,None));assert!(due(true,false,None));
        assert!(!due(true,false,Some(Duration::from_secs(2))));
        assert!(!due(false,true,Some(Duration::from_secs(59))));
        assert!(due(false,true,Some(Duration::from_secs(60))));
    }
}
