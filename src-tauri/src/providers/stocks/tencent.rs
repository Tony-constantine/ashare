use super::{market, parser, StockQuote};
use crate::storage::WatchStockRow;
use std::io::Read;

const TENCENT_ENDPOINT: &str = "https://qt.gtimg.cn/q=";

pub fn fetch(agent: &ureq::Agent, rows: &[WatchStockRow]) -> Result<Vec<StockQuote>, String> {
    if rows.is_empty() {
        return Ok(Vec::new());
    }
    let symbols: Vec<String> = rows
        .iter()
        .map(|row| market::symbol(&row.market, &row.stock_code))
        .collect();
    let url = format!("{TENCENT_ENDPOINT}{}", symbols.join(","));
    let response = agent.get(&url).call().map_err(|error| error.to_string())?;
    let mut bytes = Vec::new();
    response
        .into_reader()
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    let (text, _, _) = encoding_rs::GBK.decode(&bytes);
    parse_tencent(&text)
}

fn parse_tencent(text: &str) -> Result<Vec<StockQuote>, String> {
    let mut quotes = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        // Shape: v_sh600519="1~贵州茅台~600519~...";
        let Some(start) = line.find('"') else {
            continue;
        };
        let Some(end) = line.rfind('"') else {
            continue;
        };
        if end <= start + 1 {
            continue;
        }
        let payload = &line[start + 1..end];
        let fields: Vec<&str> = payload.split('~').collect();
        if fields.len() < 38 {
            continue;
        }
        let code = parser::string_at(&fields, 2).trim().to_string();
        let market_value = market::market_for_code(&code)
            .map(str::to_string)
            .unwrap_or_default();
        let price = parser::f64_at(&fields, 3);
        quotes.push(StockQuote {
            stock_code: code,
            market: market_value,
            stock_name: parser::string_at(&fields, 1).trim().to_string(),
            price,
            prev_close: parser::f64_at(&fields, 4),
            open: parser::f64_at(&fields, 5),
            high: parser::f64_at(&fields, 33),
            low: parser::f64_at(&fields, 34),
            change_amount: parser::f64_at(&fields, 31),
            change_pct: parser::f64_at(&fields, 32),
            volume: parser::f64_at(&fields, 6),
            turnover: parser::f64_at(&fields, 37), // Reported in 10k CNY (万元).
            timestamp: parser::normalize_timestamp(parser::string_at(&fields, 30)),
            is_suspended: price <= 0.0,
        });
    }
    Ok(quotes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_tencent_fields() {
        let sample = "v_sh600519=\"1~贵州茅台~600519~1660.07~1655.00~1658.00~12345~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261103150000~5.07~0.31~1666.00~1650.00~~12345~205000~0.12~30.5~\";";
        let quotes = parse_tencent(sample).unwrap();
        assert_eq!(quotes.len(), 1);
        let quote = &quotes[0];
        assert_eq!(quote.stock_code, "600519");
        assert_eq!(quote.market, "sh");
        assert_eq!(quote.stock_name, "贵州茅台");
        assert!((quote.price - 1660.07).abs() < 1e-9);
        assert!((quote.prev_close - 1655.00).abs() < 1e-9);
        assert!((quote.change_amount - 5.07).abs() < 1e-9);
        assert!((quote.change_pct - 0.31).abs() < 1e-9);
        assert!((quote.high - 1666.00).abs() < 1e-9);
        assert!((quote.low - 1650.00).abs() < 1e-9);
        assert_eq!(quote.timestamp, "2026-11-03 15:00:00");
        assert!(!quote.is_suspended);
    }

    #[test]
    fn skips_malformed_lines() {
        assert!(parse_tencent("garbage line").unwrap().is_empty());
        assert!(parse_tencent("v_sh600519=\"\";").unwrap().is_empty());
    }
}
