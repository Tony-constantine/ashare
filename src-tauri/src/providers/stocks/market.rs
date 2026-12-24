use chrono::{Datelike, DateTime, FixedOffset, TimeZone, Timelike, Utc};

/// China Standard Time (UTC+8). Both exchanges publish their session clock in
/// CST, so the phase must be evaluated in CST no matter where the machine is
/// set — using `Local` shifts the whole polling window for anyone outside UTC+8.
pub const CHINA_OFFSET_SECONDS: i32 = 8 * 3600;

pub fn china_offset() -> FixedOffset {
    FixedOffset::east_opt(CHINA_OFFSET_SECONDS).expect("UTC+8 is a valid offset")
}

/// The current instant expressed in China Standard Time.
pub fn china_now() -> DateTime<FixedOffset> {
    Utc::now().with_timezone(&china_offset())
}

// Maps a 6-digit A-share code to its exchange prefix.
// Shanghai: 60x/68x/90x (B-share); Shenzhen: 00x/30x/20x (B-share).
// Beijing (8xxxxx/4xxxxx) is reserved for a later release.
pub fn market_for_code(code: &str) -> Option<&'static str> {
    if code.len() != 6 || !code.chars().all(|character| character.is_ascii_digit()) {
        return None;
    }
    let first = code.chars().next()?;
    match first {
        '6' | '9' => Some("sh"),
        '0' | '2' | '3' => Some("sz"),
        '4' | '8' => None, // Beijing exchange not enabled in v1.
        _ => None,
    }
}

// Builds the lowercase prefixed symbol used by Tencent/Sina, e.g. "sh600519".
pub fn symbol(market: &str, code: &str) -> String {
    format!("{market}{code}")
}

// Normalizes raw user input: strips whitespace, common prefixes and non-digits.
pub fn normalize_code(input: &str) -> String {
    let trimmed = input.trim().to_lowercase();
    let digits: String = trimmed
        .chars()
        .filter(|character| character.is_ascii_digit())
        .collect();
    // Keep only the last 6 digits if a prefix or stray numbers were attached.
    if digits.len() >= 6 {
        digits[digits.len() - 6..].to_string()
    } else {
        digits
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MarketPhase {
    Closed,
    PreOpen,
    CallAuction,
    Morning,
    LunchBreak,
    Afternoon,
}

fn minutes_since_midnight<Tz: TimeZone>(now: &DateTime<Tz>) -> u32 {
    now.hour() * 60 + now.minute()
}

// Phase based on the Shanghai/Shenzhen session clock, in CST. Public holidays
// are not modeled: a weekday holiday still reports a trading phase, while the
// returned quotes simply remain unchanged.
pub fn market_phase<Tz: TimeZone>(now: &DateTime<Tz>) -> MarketPhase {
    if now.weekday().num_days_from_monday() >= 5 {
        return MarketPhase::Closed;
    }
    let minutes = minutes_since_midnight(now);
    match minutes {
        value if value < 9 * 60 + 15 => MarketPhase::PreOpen,
        value if value < 9 * 60 + 30 => MarketPhase::CallAuction,
        value if value < 11 * 60 + 30 => MarketPhase::Morning,
        value if value < 13 * 60 => MarketPhase::LunchBreak,
        value if value < 15 * 60 => MarketPhase::Afternoon,
        _ => MarketPhase::Closed,
    }
}

// Polling window: 9:15-11:30 and 13:00-15:00 on weekdays, CST.
//
// LunchBreak is deliberately excluded. Quotes do not move between 11:30 and
// 13:00, so polling then only burns requests while making the "last updated"
// stamp look fresher than the data actually is.
pub fn is_polling_time<Tz: TimeZone>(now: &DateTime<Tz>) -> bool {
    matches!(
        market_phase(now),
        MarketPhase::CallAuction | MarketPhase::Morning | MarketPhase::Afternoon
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDate;

    /// Builds a CST instant: `day` is days from Mon 2026-11-02, so day 0 is a
    /// Monday and day 5 is a Saturday.
    fn cst(day: i64, hour: u32, minute: u32) -> DateTime<FixedOffset> {
        let naive = NaiveDate::from_ymd_opt(2026, 11, 2)
            .unwrap()
            .and_hms_opt(hour, minute, 0)
            .unwrap()
            + chrono::Duration::days(day);
        naive.and_local_timezone(china_offset()).unwrap()
    }

    #[test]
    fn detects_market_prefix() {
        assert_eq!(market_for_code("600519"), Some("sh"));
        assert_eq!(market_for_code("688981"), Some("sh"));
        assert_eq!(market_for_code("000001"), Some("sz"));
        assert_eq!(market_for_code("300750"), Some("sz"));
        assert_eq!(market_for_code("002594"), Some("sz"));
        assert_eq!(market_for_code("830799"), None);
        assert_eq!(market_for_code("abc"), None);
        assert_eq!(market_for_code("12345"), None);
    }

    #[test]
    fn normalizes_unpadded_input() {
        assert_eq!(normalize_code("sh600519"), "600519");
        assert_eq!(normalize_code(" 600519 "), "600519");
        assert_eq!(normalize_code("600519.SH"), "600519");
        assert_eq!(normalize_code("000001"), "000001");
    }

    #[test]
    fn builds_symbol() {
        assert_eq!(symbol("sh", "600519"), "sh600519");
        assert_eq!(symbol("sz", "000001"), "sz000001");
    }

    #[test]
    fn maps_session_clock_to_phases() {
        assert_eq!(market_phase(&cst(0, 9, 0)), MarketPhase::PreOpen);
        assert_eq!(market_phase(&cst(0, 9, 15)), MarketPhase::CallAuction);
        assert_eq!(market_phase(&cst(0, 9, 30)), MarketPhase::Morning);
        assert_eq!(market_phase(&cst(0, 11, 29)), MarketPhase::Morning);
        assert_eq!(market_phase(&cst(0, 11, 30)), MarketPhase::LunchBreak);
        assert_eq!(market_phase(&cst(0, 13, 0)), MarketPhase::Afternoon);
        assert_eq!(market_phase(&cst(0, 14, 59)), MarketPhase::Afternoon);
        assert_eq!(market_phase(&cst(0, 15, 0)), MarketPhase::Closed);
    }

    #[test]
    fn polls_only_inside_trading_sessions() {
        // 9:15-11:30 and 13:00-15:00 poll; pre-open, lunch and after-hours do not.
        assert!(!is_polling_time(&cst(0, 9, 14)));
        assert!(is_polling_time(&cst(0, 9, 15)));
        assert!(is_polling_time(&cst(0, 11, 29)));
        assert!(!is_polling_time(&cst(0, 11, 30)));
        assert!(!is_polling_time(&cst(0, 12, 59)));
        assert!(is_polling_time(&cst(0, 13, 0)));
        assert!(is_polling_time(&cst(0, 14, 59)));
        assert!(!is_polling_time(&cst(0, 15, 0)));
    }

    #[test]
    fn never_polls_on_weekends() {
        assert!(!is_polling_time(&cst(5, 10, 0))); // Saturday
        assert!(!is_polling_time(&cst(6, 10, 0))); // Sunday
        assert_eq!(market_phase(&cst(5, 10, 0)), MarketPhase::Closed);
    }

    #[test]
    fn phase_is_independent_of_machine_timezone() {
        // 03:00 UTC is 11:00 CST (trading) but would be pre-open if read as UTC.
        let instant = Utc.with_ymd_and_hms(2026, 11, 3, 3, 0, 0).unwrap();
        let in_china = instant.with_timezone(&china_offset());
        assert_eq!(market_phase(&in_china), MarketPhase::Morning);
        assert!(is_polling_time(&in_china));
        // The same instant read in UTC must not look like a trading session.
        assert!(!is_polling_time(&instant));
    }

    #[test]
    fn china_offset_is_utc_plus_eight() {
        assert_eq!(china_offset().local_minus_utc(), CHINA_OFFSET_SECONDS);
        assert_eq!(china_now().offset().local_minus_utc(), 8 * 3600);
    }
}
