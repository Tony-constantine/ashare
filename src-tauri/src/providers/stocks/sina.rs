use super::{market, parser, StockQuote};
use crate::storage::WatchStockRow;
use std::io::Read;

const SINA_ENDPOINT: &str = "https://hq.sinajs.cn/list=";
const SINA_REFERER: &str = "https://finance.sina.com.cn";

pub fn fetch(agent: &ureq::Agent, rows: &[WatchStockRow]) -> Result<Vec<StockQuote>, String> {
    if rows.is_empty() {
        return Ok(Vec::new());
    }
    let symbols: Vec<String> = rows
        .iter()
        .map(|row| market::symbol(&row.market, &row.stock_code))
        .collect();
    let url = format!("{SINA_ENDPOINT}{}", symbols.join(","));
    let response = agent
        .get(&url)
        .set("Referer", SINA_REFERER)
        .call()
        .map_err(|error| error.to_string())?;
    let mut bytes = Vec::new();
    response
        .into_reader()
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    let (text, _, _) = encoding_rs::GBK.decode(&bytes);
    parse_sina(&text)
}

fn parse_sina(text: &str) -> Result<Vec<StockQuote>, String> {
    let mut quotes = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        // Shape: var hq_str_sh600519="名称,开,昨收,现价,...,2026-11-03,15:00:00,00";
        let Some(eq) = line.find('=') else {
            continue;
        };
        let declaration = &line[..eq];
        let Some(declaration) = declaration.strip_prefix("var hq_str_") else {
            continue;
        };
        let full_symbol = declaration.trim();
        if full_symbol.len() < 8 {
            continue;
        }
        let market_value = &full_symbol[0..2];
        let code = &full_symbol[2..8];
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
        let fields: Vec<&str> = payload.split(',').collect();
        if fields.len() < 32 {
            continue;
        }
        let price = parser::f64_at(&fields, 3);
        let prev_close = parser::f64_at(&fields, 2);
        let change_amount = price - prev_close;
        let change_pct = if prev_close > 0.0 {
            change_amount / prev_close * 100.0
        } else {
            0.0
        };
        // Sina reports shares and CNY; normalize to lots (手) and 10k CNY (万元).
        let volume_lots = parser::f64_at(&fields, 8) / 100.0;
        let turnover_wan = parser::f64_at(&fields, 9) / 10_000.0;
        let timestamp = format!(
            "{} {}",
            parser::string_at(&fields, 30).trim(),
            parser::string_at(&fields, 31).trim(),
        );
        quotes.push(StockQuote {
            stock_code: code.to_string(),
            market: market_value.to_string(),
            stock_name: parser::string_at(&fields, 0).trim().to_string(),
            price,
            prev_close,
            open: parser::f64_at(&fields, 1),
            high: parser::f64_at(&fields, 4),
            low: parser::f64_at(&fields, 5),
            change_amount,
            change_pct,
            volume: volume_lots,
            turnover: turnover_wan,
            timestamp,
            is_suspended: price <= 0.0,
        });
    }
    Ok(quotes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_sina_and_normalizes_units() {
        let sample = "var hq_str_sh600519=\"贵州茅台,1658.000,1655.000,1660.070,1666.000,1650.000,1660.070,1660.080,1234500,2050000000,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2026-11-03,15:00:00,00\";";
        let quotes = parse_sina(sample).unwrap();
        assert_eq!(quotes.len(), 1);
        let quote = &quotes[0];
        assert_eq!(quote.stock_code, "600519");
        assert_eq!(quote.market, "sh");
        assert_eq!(quote.stock_name, "贵州茅台");
        assert!((quote.price - 1660.07).abs() < 1e-9);
        assert!((quote.change_amount - 5.07).abs() < 1e-6);
        assert!((quote.volume - 12345.0).abs() < 1e-9);
        assert!((quote.turnover - 205000.0).abs() < 1e-6);
        assert_eq!(quote.timestamp, "2026-11-03 15:00:00");
    }

    #[test]
    fn skips_unknown_declarations() {
        assert!(parse_sina("something_else=1").unwrap().is_empty());
    }
}
