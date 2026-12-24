// Safe field accessors for the tilde/comma separated quote payloads. Missing or
// unparsable numeric fields collapse to 0.0 rather than failing the whole batch.
pub fn f64_at(fields: &[&str], index: usize) -> f64 {
    fields
        .get(index)
        .and_then(|value| value.trim().parse::<f64>().ok())
        .unwrap_or(0.0)
}

pub fn string_at<'a>(fields: &'a [&'a str], index: usize) -> &'a str {
    fields.get(index).copied().unwrap_or("")
}

/// Normalizes a source timestamp to `YYYY-MM-DD HH:MM:SS`.
///
/// Tencent packs it as `20261103150000` while Sina already sends the spaced
/// form. Unifying here lets the UI show the exchange's own stamp — which is what
/// actually reveals stale data during a lunch break — without per-source
/// formatting in the panel. Anything unrecognized is passed through trimmed.
pub fn normalize_timestamp(raw: &str) -> String {
    let digits: String = raw.chars().filter(|character| character.is_ascii_digit()).collect();
    if digits.len() == 14 {
        return format!(
            "{}-{}-{} {}:{}:{}",
            &digits[0..4],
            &digits[4..6],
            &digits[6..8],
            &digits[8..10],
            &digits[10..12],
            &digits[12..14]
        );
    }
    raw.trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unpacks_tencent_timestamp() {
        assert_eq!(
            normalize_timestamp("20261103150000"),
            "2026-11-03 15:00:00"
        );
    }

    #[test]
    fn passes_sina_timestamp_through() {
        assert_eq!(
            normalize_timestamp(" 2026-11-03 15:00:00 "),
            "2026-11-03 15:00:00"
        );
    }

    #[test]
    fn leaves_unrecognized_stamps_alone() {
        assert_eq!(normalize_timestamp(""), "");
        assert_eq!(normalize_timestamp("--"), "--");
        // 13 digits is not a full stamp; guessing would invent a time.
        assert_eq!(normalize_timestamp("2026110315000"), "2026110315000");
    }

    #[test]
    fn missing_numeric_fields_collapse_to_zero() {
        let fields = ["1.5", "", "abc"];
        assert_eq!(f64_at(&fields, 0), 1.5);
        assert_eq!(f64_at(&fields, 1), 0.0);
        assert_eq!(f64_at(&fields, 2), 0.0);
        assert_eq!(f64_at(&fields, 9), 0.0);
        assert_eq!(string_at(&fields, 9), "");
    }
}
