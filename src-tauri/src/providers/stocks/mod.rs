pub mod intraday;
mod market;
mod parser;
mod health;
mod sina;
mod tencent;

pub use health::{SourceId, SourceRegistry, SourceReport};

use crate::storage::WatchStockRow;
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockQuote {
    pub stock_code: String,
    pub market: String,
    pub stock_name: String,
    pub price: f64,
    pub prev_close: f64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub change_amount: f64,
    pub change_pct: f64,
    pub volume: f64,
    pub turnover: f64,
    pub timestamp: String,
    pub is_suspended: bool,
}

/// Circuit-breaker and request counters, shared by every quote path so the state
/// survives between polls. Wrapped in `Arc` because the commands hand it into
/// `spawn_blocking`, which needs an owned handle.
#[derive(Clone)]
pub struct QuoteSourceState(pub Arc<Mutex<SourceRegistry>>);

impl Default for QuoteSourceState {
    fn default() -> Self {
        Self(Arc::new(Mutex::new(SourceRegistry::new())))
    }
}

pub fn lock_sources(state: &QuoteSourceState) -> Result<std::sync::MutexGuard<'_, SourceRegistry>, String> {
    state
        .0
        .lock()
        .map_err(|_| "Quote source state was poisoned".to_string())
}

fn build_agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(6))
        .build()
}

/// The quotes plus the source that served them.
pub type QuoteBatch = (Vec<StockQuote>, Option<SourceId>);

/// Fetches one batch, honouring the per-source circuit breaker.
///
/// Ordering and skipping live in `SourceRegistry::plan`: the primary goes first
/// unless it is in backoff, and a source in backoff is never requested. When both
/// are in backoff this returns an error having made zero requests, which is the
/// whole point — a provider that started rejecting us sees our traffic drop to
/// nothing instead of doubling because we now also ask the fallback.
pub fn fetch_quotes_with(
    rows: &[WatchStockRow],
    registry: &mut SourceRegistry,
) -> Result<QuoteBatch, String> {
    fetch_quotes_with_at(rows, registry, &china_now(), false)
}

pub fn fetch_quotes_manually(rows: &[WatchStockRow], registry: &mut SourceRegistry) -> Result<QuoteBatch, String> {
    fetch_quotes_with_at(rows, registry, &china_now(), true)
}

fn fetch_quotes_with_at(
    rows: &[WatchStockRow],
    registry: &mut SourceRegistry,
    market_now: &chrono::DateTime<chrono::FixedOffset>,
    allow_closed: bool,
) -> Result<QuoteBatch, String> {
    if (!allow_closed && !is_polling(market_now)) || rows.is_empty() {
        return Ok((Vec::new(), None));
    }

    let now = Instant::now();
    registry.record_blocked_skips(now);
    let plan = registry.plan(now);
    if plan.is_empty() {
        registry.record_open_circuit();
        let wait = registry.seconds_until_available(now);
        return Err(format!(
            "行情源均在退避中，约 {wait} 秒后自动重试（连续请求失败后暂停，避免被数据源封禁）"
        ));
    }

    let agent = build_agent();
    let mut last_error = String::from("没有可用的行情源");
    for id in plan {
        if !allow_closed && !is_polling(&china_now()) { return Ok((Vec::new(), None)); }
        registry.record_request(id);
        let attempt = match id {
            SourceId::Tencent => tencent::fetch(&agent, rows),
            SourceId::Sina => sina::fetch(&agent, rows),
        };
        match attempt {
            Ok(quotes) if !quotes.is_empty() => {
                registry.record_success(id);
                return Ok((quotes, Some(id)));
            }
            // A 200 carrying an empty payload is how these endpoints soft-block a
            // client. Counting it as success would hide the block and keep us
            // polling a source that already stopped answering.
            Ok(_) => {
                last_error = format!("{} 返回空响应", id.display_name());
                registry.record_failure(id, Instant::now(), &last_error);
            }
            Err(error) => {
                last_error = format!("{} 请求失败：{error}", id.display_name());
                registry.record_failure(id, Instant::now(), &last_error);
            }
        }
    }
    Err(last_error)
}

/// Current counters, for the UI to show which source is serving and how often.
pub fn source_report(state: &QuoteSourceState) -> Result<SourceReport, String> {
    Ok(lock_sources(state)?.report(Instant::now()))
}


// Exposed to the command layer so the UI can decide whether to keep polling.
// Both take the instant in China Standard Time; see market::china_now.
pub fn market_phase_string<Tz: chrono::TimeZone>(
    now: &chrono::DateTime<Tz>,
) -> String {
    format!("{:?}", market::market_phase(now))
}

pub fn is_polling<Tz: chrono::TimeZone>(now: &chrono::DateTime<Tz>) -> bool {
    market::is_polling_time(now)
}

/// The current instant in China Standard Time, the clock the exchanges use.
pub fn china_now() -> chrono::DateTime<chrono::FixedOffset> {
    market::china_now()
}

pub fn market_for_code(code: &str) -> Option<&'static str> {
    market::market_for_code(code)
}

pub fn normalize_code(input: &str) -> String {
    market::normalize_code(input)
}

/// Decodes a watchlist import file. Editors and broker clients disagree on
/// encoding: modern tools write UTF-8, Excel's "Unicode CSV" is UTF-16, and
/// 同花顺 PC still writes ANSI/GBK. `read_to_string` would reject everything but
/// UTF-8 and fail the whole import, so detect the BOM first and fall back to GBK.
pub fn decode_text(bytes: &[u8]) -> String {
    if let Some(body) = bytes.strip_prefix(&[0xFF, 0xFE][..]) {
        return encoding_rs::UTF_16LE.decode(body).0.into_owned();
    }
    if let Some(body) = bytes.strip_prefix(&[0xFE, 0xFF][..]) {
        return encoding_rs::UTF_16BE.decode(body).0.into_owned();
    }
    let body = bytes
        .strip_prefix(&[0xEF, 0xBB, 0xBF][..])
        .unwrap_or(bytes);
    if let Ok(text) = std::str::from_utf8(body) {
        return text.to_string();
    }
    encoding_rs::GBK.decode(body).0.into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_utf8_with_and_without_bom() {
        assert_eq!(decode_text("600519,贵州茅台".as_bytes()), "600519,贵州茅台");
        let mut bom = vec![0xEF, 0xBB, 0xBF];
        bom.extend_from_slice("600519".as_bytes());
        assert_eq!(decode_text(&bom), "600519");
    }

    #[test]
    fn decodes_gbk_export() {
        // 同花顺-style ANSI export: GBK bytes for "600519,贵州茅台".
        let (bytes, _, _) = encoding_rs::GBK.encode("600519,贵州茅台");
        // Guard the premise: these bytes are exactly what read_to_string rejects.
        assert!(std::str::from_utf8(&bytes).is_err());
        assert_eq!(decode_text(&bytes), "600519,贵州茅台");
    }

    #[test]
    fn decodes_utf16_csv_export() {
        let mut bytes = vec![0xFF, 0xFE];
        for unit in "600519".encode_utf16() {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }
        assert_eq!(decode_text(&bytes), "600519");
    }
}

#[cfg(test)]
mod session_guard_tests {
    use super::*;
    use chrono::TimeZone;
    #[test]
    fn closed_sessions_do_not_touch_any_quote_source() {
        let row = WatchStockRow { id: 1, stock_code: "600519".into(), market: "sh".into(),
            stock_name: "test".into(), group_name: "default".into(), sort_order: 0,
            created_at: String::new(), updated_at: String::new() };
        for (day, hour) in [(3, 0), (3, 12), (3, 15), (7, 10)] {
            let now = chrono::FixedOffset::east_opt(8 * 3600).unwrap()
                .with_ymd_and_hms(2026, 11, day, hour, 0, 0).unwrap();
            let mut registry = SourceRegistry::new();
            let (quotes, source) = fetch_quotes_with_at(std::slice::from_ref(&row), &mut registry, &now, false).unwrap();
            assert!(quotes.is_empty()); assert!(source.is_none());
            assert_eq!(registry.report(Instant::now()).total_requests, 0);
            // Explicit manual intent bypasses the session gate, but not the
            // source circuit breaker. Blocking both sources keeps this test offline.
            registry.record_failure(SourceId::Tencent, Instant::now(), "test");
            registry.record_failure(SourceId::Sina, Instant::now(), "test");
            let result = fetch_quotes_with_at(std::slice::from_ref(&row), &mut registry, &now, true);
            assert!(result.is_err());
            assert_eq!(registry.report(Instant::now()).open_circuit_skips, 1);
            assert_eq!(registry.report(Instant::now()).total_requests, 0);
        }
    }
}
