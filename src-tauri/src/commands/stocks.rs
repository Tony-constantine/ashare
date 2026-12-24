use crate::providers::stocks;
use crate::storage::{self, DbState, WatchStockRow};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use tauri::State;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub added: i64,
    pub skipped: i64,
    pub invalid: i64,
    pub rows: Vec<WatchStockRow>,
}

fn lock_error() -> String {
    "Database lock failed".to_string()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketPhaseResponse {
    pub phase: String,
    pub is_polling: bool,
}

#[tauri::command]
pub fn get_market_phase() -> MarketPhaseResponse {
    // Evaluate the session clock in China Standard Time, not the machine's zone.
    let now = stocks::china_now();
    MarketPhaseResponse {
        phase: stocks::market_phase_string(&now),
        is_polling: stocks::is_polling(&now),
    }
}

fn probe_row(market: &str, code: &str) -> WatchStockRow {
    WatchStockRow {
        id: 0,
        stock_code: code.to_string(),
        market: market.to_string(),
        stock_name: String::new(),
        group_name: "默认".to_string(),
        sort_order: 0,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

/// Turns import file text into deduplicated `(market, code)` candidates.
///
/// The first comma/tab/space separated field of each line is the code. Lines
/// without any digit (a header such as `股票代码,股票名称`) are ignored, while a
/// line that does carry digits but maps to no supported exchange is counted as
/// invalid so the UI can report it. First-seen order is preserved: a broker
/// export lists stocks the way the user arranged them, and that order becomes
/// the watchlist's `sort_order`.
fn parse_candidates(content: &str) -> (Vec<(String, String)>, i64) {
    let mut invalid = 0i64;
    let mut seen = HashSet::new();
    let mut candidates: Vec<(String, String)> = Vec::new();
    for line in content.lines() {
        let first = line
            .split([',', '\t', ' '])
            .next()
            .unwrap_or("")
            .trim();
        if first.is_empty() {
            continue;
        }
        let code = stocks::normalize_code(first);
        if code.is_empty() {
            continue;
        }
        match stocks::market_for_code(&code) {
            Some(market) => {
                let entry = (market.to_string(), code);
                if seen.insert(entry.clone()) {
                    candidates.push(entry);
                }
            }
            None => invalid += 1,
        }
    }
    (candidates, invalid)
}

#[tauri::command]
pub async fn get_stock_quotes(
    manual: Option<bool>,
    state: State<'_, DbState>,
    sources: State<'_, stocks::QuoteSourceState>,
) -> Result<Vec<stocks::StockQuote>, String> {
    let manual = manual.unwrap_or(false);
    let rows = {
        let conn = state.0.lock().map_err(|_| lock_error())?;
        if !manual && !stocks::is_polling(&stocks::china_now()) {
            return storage::load_quotes(&conn);
        }
        storage::list_watch(&conn).map_err(|error| error.to_string())?
    };
    let registry = sources.inner().clone();
    let quotes = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<stocks::StockQuote>, String> {
        let mut guard = stocks::lock_sources(&registry)?;
        let (quotes, _) = if manual { stocks::fetch_quotes_manually(&rows, &mut guard)? }
            else { stocks::fetch_quotes_with(&rows, &mut guard)? };
        Ok(quotes)
    })
    .await
    .map_err(|_| "Quote task failed".to_string())??;
    let conn = state.0.lock().map_err(|_| lock_error())?;
    storage::save_quotes(&conn, &quotes)?;
    // Read the complete persisted set so partial upstream responses do not erase
    // the last known quote of other watchlist entries.
    storage::load_quotes(&conn)
}

/// Per-source request counters and circuit-breaker state, for the UI to show
/// which endpoint is currently serving and how much traffic we have sent.
#[tauri::command]
pub fn get_quote_source_report(
    sources: State<'_, stocks::QuoteSourceState>,
) -> Result<stocks::SourceReport, String> {
    stocks::source_report(sources.inner())
}

#[tauri::command]
pub fn list_watch_stocks(
    state: State<'_, DbState>,
) -> Result<Vec<WatchStockRow>, String> {
    let conn = state.0.lock().map_err(|_| lock_error())?;
    storage::list_watch(&conn).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn add_watch_stock(
    code: String,
    state: State<'_, DbState>,
    sources: State<'_, stocks::QuoteSourceState>,
) -> Result<WatchStockRow, String> {
    let normalized = stocks::normalize_code(&code);
    let market_value = stocks::market_for_code(&normalized)
        .ok_or_else(|| format!("无法识别的股票代码：{code}"))?
        .to_string();

    {
        let conn = state.0.lock().map_err(|_| lock_error())?;
        if storage::exists(&conn, &market_value, &normalized)
            .map_err(|error| error.to_string())?
        {
            return Err("该股票已在自选列表中".to_string());
        }
    }

    // Resolve the display name with a single-code quote probe; fall back to the
    // code. The probe goes through the same registry as polling, so it cannot be
    // used to hammer a source the breaker has already backed off from.
    let probe = probe_row(&market_value, &normalized);
    let registry = sources.inner().clone();
    let name = tauri::async_runtime::spawn_blocking(
        move || -> Result<stocks::QuoteBatch, String> {
            let mut guard = stocks::lock_sources(&registry)?;
            let batch = stocks::fetch_quotes_with(std::slice::from_ref(&probe), &mut guard)?;
            Ok(batch)
        },
    )
    .await
    .map_err(|_| "Quote task failed".to_string())?
    .ok()
    .and_then(|batch| batch.0.into_iter().next())
    .map(|quote| quote.stock_name)
    .filter(|value| !value.is_empty())
    .unwrap_or_else(|| normalized.clone());

    // The lock was released for the network probe above, so the pre-check can go
    // stale. Treat the UNIQUE index as the authority and translate its rejection
    // into the same message the pre-check produces.
    let conn = state.0.lock().map_err(|_| lock_error())?;
    storage::add_watch(&conn, &market_value, &normalized, &name, None).map_err(|error| {
        if storage::is_unique_violation(&error) {
            return "该股票已在自选列表中".to_string();
        }
        error.to_string()
    })
}

#[tauri::command]
pub fn remove_watch_stock(
    id: i64,
    state: State<'_, DbState>,
) -> Result<usize, String> {
    let conn = state.0.lock().map_err(|_| lock_error())?;
    storage::remove_watch(&conn, id).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn reorder_watch_stocks(
    ordered_ids: Vec<i64>,
    state: State<'_, DbState>,
) -> Result<(), String> {
    let conn = state.0.lock().map_err(|_| lock_error())?;
    storage::update_sort_order(&conn, &ordered_ids).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn import_watch_stocks(
    path: String,
    state: State<'_, DbState>,
    sources: State<'_, stocks::QuoteSourceState>,
) -> Result<ImportResult, String> {
    // Reading and decoding are blocking syscalls; keep them off the async runtime.
    let decoded = tauri::async_runtime::spawn_blocking(move || {
        std::fs::read(&path)
            .map(|bytes| stocks::decode_text(&bytes))
            .map_err(|error| format!("读取文件失败：{error}"))
    })
    .await
    .map_err(|_| "Import task failed".to_string())?;
    let content = decoded?;

    let (candidates, invalid) = parse_candidates(&content);

    let mut skipped = 0i64;
    let fresh: Vec<(String, String)> = {
        let conn = state.0.lock().map_err(|_| lock_error())?;
        let mut fresh = Vec::new();
        for (market, code) in candidates {
            if storage::exists(&conn, &market, &code)
                .map_err(|error| error.to_string())?
            {
                skipped += 1;
            } else {
                fresh.push((market, code));
            }
        }
        fresh
    };

    let probes: Vec<WatchStockRow> = fresh
        .iter()
        .map(|(market, code)| probe_row(market, code))
        .collect();
    let registry = sources.inner().clone();
    let name_map = tauri::async_runtime::spawn_blocking(
        move || -> Result<Vec<stocks::StockQuote>, String> {
            let mut guard = stocks::lock_sources(&registry)?;
            let (quotes, _) = stocks::fetch_quotes_with(&probes, &mut guard)?;
            Ok(quotes)
        },
    )
    .await
    .map_err(|_| "Import task failed".to_string())?
    .map(|quotes| {
        let mut map = HashMap::new();
        for quote in quotes {
            map.insert((quote.market, quote.stock_code), quote.stock_name);
        }
        map
    })
    // A failed name probe must not abort the import; rows fall back to the code.
    .unwrap_or_default();

    let entries: Vec<(String, String, String)> = fresh
        .iter()
        .map(|(market, code)| {
            let name = name_map
                .get(&(market.clone(), code.clone()))
                .filter(|value| !value.is_empty())
                .cloned()
                .unwrap_or_else(|| code.clone());
            (market.clone(), code.clone(), name)
        })
        .collect();

    let conn = state.0.lock().map_err(|_| lock_error())?;
    let outcome =
        storage::add_watch_batch(&conn, &entries).map_err(|error| error.to_string())?;
    // Anything the UNIQUE index rejected was added concurrently: a skip, not a row.
    skipped += outcome.duplicates as i64;

    Ok(ImportResult {
        added: outcome.rows.len() as i64,
        skipped,
        invalid,
        rows: outcome.rows,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_plain_code_list_in_file_order() {
        let (candidates, invalid) = parse_candidates("600519\n000001\n");
        assert_eq!(
            candidates,
            vec![
                ("sh".to_string(), "600519".to_string()),
                ("sz".to_string(), "000001".to_string())
            ]
        );
        assert_eq!(invalid, 0);
    }

    #[test]
    fn parses_ths_style_csv_and_ignores_header() {
        let content = "股票代码,股票名称,市场\n600519,贵州茅台,SH\n000001,平安银行,SZ\n";
        let (candidates, invalid) = parse_candidates(content);
        assert_eq!(
            candidates,
            vec![
                ("sh".to_string(), "600519".to_string()),
                ("sz".to_string(), "000001".to_string())
            ]
        );
        // The header carries no digits, so it is ignored rather than counted bad.
        assert_eq!(invalid, 0);
    }

    #[test]
    fn deduplicates_and_counts_unsupported_codes() {
        let (candidates, invalid) = parse_candidates("000001\nsh600519\n600519.SH\n830799\nabc123\n");
        assert_eq!(
            candidates,
            vec![
                ("sz".to_string(), "000001".to_string()),
                ("sh".to_string(), "600519".to_string())
            ]
        );
        // 830799 (Beijing) and abc123 both carry digits but map to no exchange.
        assert_eq!(invalid, 2);
    }

    #[test]
    fn ignores_blank_and_digit_free_lines() {
        let (candidates, invalid) = parse_candidates("\n   \n# 自选股导出\n备注说明\n");
        assert!(candidates.is_empty());
        assert_eq!(invalid, 0);
    }
}


#[tauri::command]
pub async fn get_stock_trends(manual:Option<bool>,state:State<'_,DbState>,intraday:State<'_,stocks::intraday::IntradayState>)->Result<Vec<stocks::intraday::IntradayTrend>,String>{
    let manual=manual.unwrap_or(false);
    let rows={let conn=state.0.lock().map_err(|_|lock_error())?;
        if !manual && !stocks::is_polling(&stocks::china_now()){return storage::load_trends(&conn);}
        storage::list_watch(&conn).map_err(|e|e.to_string())?};
    let cache=intraday.inner().clone();
    let fresh=tauri::async_runtime::spawn_blocking(move||stocks::intraday::fetch(&rows,manual,&cache)).await.map_err(|e|e.to_string())?;
    let conn=state.0.lock().map_err(|_|lock_error())?;storage::save_trends(&conn,&fresh)?;storage::load_trends(&conn)
}
