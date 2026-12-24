use serde::Serialize;
use std::time::{Duration, Instant};

/// The two quote endpoints, in preference order.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SourceId {
    Tencent,
    Sina,
}

impl SourceId {
    pub fn label(self) -> &'static str {
        match self {
            SourceId::Tencent => "tencent",
            SourceId::Sina => "sina",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            SourceId::Tencent => "腾讯",
            SourceId::Sina => "新浪",
        }
    }
}

pub const ALL_SOURCES: [SourceId; 2] = [SourceId::Tencent, SourceId::Sina];

/// Delay after 1, 2, 3 and 4+ consecutive failures. The last entry is the cap.
///
/// The point is to stop re-probing a source that is already rejecting us. Before
/// this existed every failed cycle immediately fired a second request at the
/// fallback and then started over at the primary next cycle, so a rate limit
/// doubled our traffic instead of reducing it.
pub const DEFAULT_BACKOFF: [Duration; 4] = [
    Duration::from_secs(5),
    Duration::from_secs(20),
    Duration::from_secs(60),
    Duration::from_secs(300),
];

#[derive(Debug)]
struct Entry {
    requests: u64,
    successes: u64,
    failures: u64,
    consecutive_failures: u32,
    blocked_skips: u64,
    blocked_until: Option<Instant>,
    last_error: Option<String>,
}

impl Default for Entry {
    fn default() -> Self {
        Self {
            requests: 0,
            successes: 0,
            failures: 0,
            consecutive_failures: 0,
            blocked_skips: 0,
            blocked_until: None,
            last_error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceStats {
    pub source: &'static str,
    pub display_name: &'static str,
    pub requests: u64,
    pub successes: u64,
    pub failures: u64,
    pub consecutive_failures: u32,
    /// Cycles where this source was skipped because it was still in backoff.
    pub blocked_skips: u64,
    pub blocked_seconds_remaining: u64,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceReport {
    /// Source that served the most recent successful batch, if any.
    pub last_used: Option<&'static str>,
    pub last_used_name: Option<&'static str>,
    pub total_requests: u64,
    /// Cycles where every source was in backoff, so no request was made at all.
    pub open_circuit_skips: u64,
    pub sources: Vec<SourceStats>,
}

/// Per-source health and request accounting.
///
/// Ordering rule: try the primary unless it is in backoff, then the fallback. A
/// source in backoff is skipped without a request, which is what keeps a
/// rate-limited provider from being hammered every cycle. Once its backoff lapses
/// it is probed exactly once, so recovery back to the richer primary is automatic.
pub struct SourceRegistry {
    backoff: Vec<Duration>,
    tencent: Entry,
    sina: Entry,
    last_good: Option<SourceId>,
    open_circuit_skips: u64,
}

impl Default for SourceRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl SourceRegistry {
    pub fn new() -> Self {
        Self::with_backoff(DEFAULT_BACKOFF.to_vec())
    }

    /// Injectable schedule so tests need not wait out a five minute cap.
    pub fn with_backoff(backoff: Vec<Duration>) -> Self {
        Self {
            backoff,
            tencent: Entry::default(),
            sina: Entry::default(),
            last_good: None,
            open_circuit_skips: 0,
        }
    }

    fn entry(&self, id: SourceId) -> &Entry {
        match id {
            SourceId::Tencent => &self.tencent,
            SourceId::Sina => &self.sina,
        }
    }

    fn entry_mut(&mut self, id: SourceId) -> &mut Entry {
        match id {
            SourceId::Tencent => &mut self.tencent,
            SourceId::Sina => &mut self.sina,
        }
    }

    pub fn backoff_for(&self, consecutive_failures: u32) -> Duration {
        if self.backoff.is_empty() {
            return Duration::from_secs(0);
        }
        let index = consecutive_failures.max(1) as usize - 1;
        self.backoff[index.min(self.backoff.len() - 1)]
    }

    pub fn is_blocked(&self, id: SourceId, now: Instant) -> bool {
        matches!(self.entry(id).blocked_until, Some(until) if until > now)
    }

    /// How much longer this source stays in backoff.
    pub fn blocked_remaining(&self, id: SourceId, now: Instant) -> Duration {
        self.entry(id)
            .blocked_until
            .map(|until| until.saturating_duration_since(now))
            .unwrap_or_default()
    }

    /// Sources to try this cycle, in order. Empty means the circuit is open.
    pub fn plan(&self, now: Instant) -> Vec<SourceId> {
        ALL_SOURCES
            .into_iter()
            .filter(|id| !self.is_blocked(*id, now))
            .collect()
    }

    pub fn record_request(&mut self, id: SourceId) {
        self.entry_mut(id).requests += 1;
    }

    pub fn record_success(&mut self, id: SourceId) {
        let entry = self.entry_mut(id);
        entry.successes += 1;
        entry.consecutive_failures = 0;
        entry.blocked_until = None;
        entry.last_error = None;
        self.last_good = Some(id);
    }

    pub fn record_failure(&mut self, id: SourceId, now: Instant, error: &str) {
        // Read first, then mutate: computing the delay from the entry while that
        // entry is mutably borrowed would be two live borrows of self.
        let streak = self.entry(id).consecutive_failures.saturating_add(1);
        let delay = self.backoff_for(streak);
        let entry = self.entry_mut(id);
        entry.failures += 1;
        entry.consecutive_failures = streak;
        entry.last_error = Some(error.to_string());
        entry.blocked_until = Some(now + delay);
    }

    /// Counts the sources this cycle skipped because they were in backoff.
    pub fn record_blocked_skips(&mut self, now: Instant) {
        for id in ALL_SOURCES {
            if self.is_blocked(id, now) {
                self.entry_mut(id).blocked_skips += 1;
            }
        }
    }

    pub fn record_open_circuit(&mut self) {
        self.open_circuit_skips += 1;
    }

    /// Shortest wait before at least one source becomes usable again.
    pub fn seconds_until_available(&self, now: Instant) -> u64 {
        ALL_SOURCES
            .into_iter()
            .map(|id| self.blocked_remaining(id, now))
            .filter(|remaining| !remaining.is_zero())
            .min()
            .map(|remaining| remaining.as_secs().saturating_add(1))
            .unwrap_or(0)
    }

    pub fn report(&self, now: Instant) -> SourceReport {
        SourceReport {
            last_used: self.last_good.map(SourceId::label),
            last_used_name: self.last_good.map(SourceId::display_name),
            total_requests: ALL_SOURCES
                .into_iter()
                .map(|id| self.entry(id).requests)
                .sum(),
            open_circuit_skips: self.open_circuit_skips,
            sources: ALL_SOURCES
                .into_iter()
                .map(|id| {
                    let entry = self.entry(id);
                    SourceStats {
                        source: id.label(),
                        display_name: id.display_name(),
                        requests: entry.requests,
                        successes: entry.successes,
                        failures: entry.failures,
                        consecutive_failures: entry.consecutive_failures,
                        blocked_skips: entry.blocked_skips,
                        blocked_seconds_remaining: self.blocked_remaining(id, now).as_secs(),
                        last_error: entry.last_error.clone(),
                    }
                })
                .collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Backoff short enough to reason about without sleeping: 1s, 2s, 3s, cap 4s.
    fn registry() -> SourceRegistry {
        SourceRegistry::with_backoff(vec![
            Duration::from_secs(1),
            Duration::from_secs(2),
            Duration::from_secs(3),
            Duration::from_secs(4),
        ])
    }

    #[test]
    fn starts_with_primary_first() {
        let now = Instant::now();
        assert_eq!(registry().plan(now), vec![SourceId::Tencent, SourceId::Sina]);
    }

    #[test]
    fn failure_opens_the_circuit_for_that_source_only() {
        let mut reg = registry();
        let now = Instant::now();
        reg.record_failure(SourceId::Tencent, now, "boom");
        // Tencent is skipped without a request; the fallback carries the cycle.
        assert_eq!(reg.plan(now), vec![SourceId::Sina]);
        assert!(reg.is_blocked(SourceId::Tencent, now));
        assert!(!reg.is_blocked(SourceId::Sina, now));
    }

    #[test]
    fn backoff_grows_and_then_caps() {
        let reg = registry();
        assert_eq!(reg.backoff_for(1), Duration::from_secs(1));
        assert_eq!(reg.backoff_for(2), Duration::from_secs(2));
        assert_eq!(reg.backoff_for(3), Duration::from_secs(3));
        assert_eq!(reg.backoff_for(4), Duration::from_secs(4));
        // Capped, not unbounded: a source must eventually be probed again.
        assert_eq!(reg.backoff_for(500), Duration::from_secs(4));
        assert_eq!(reg.backoff_for(0), Duration::from_secs(1));
    }

    #[test]
    fn consecutive_failures_escalate_the_delay() {
        let mut reg = registry();
        let now = Instant::now();
        reg.record_failure(SourceId::Tencent, now, "e1");
        assert_eq!(
            reg.blocked_remaining(SourceId::Tencent, now),
            Duration::from_secs(1)
        );
        // Simulate the block lapsing, then fail again.
        let later = now + Duration::from_secs(2);
        assert!(!reg.is_blocked(SourceId::Tencent, later));
        reg.record_failure(SourceId::Tencent, later, "e2");
        assert_eq!(
            reg.blocked_remaining(SourceId::Tencent, later),
            Duration::from_secs(2)
        );
        assert_eq!(reg.report(later).sources[0].failures, 2);
    }

    #[test]
    fn source_returns_to_the_plan_once_backoff_lapses() {
        let mut reg = registry();
        let now = Instant::now();
        reg.record_failure(SourceId::Tencent, now, "boom");
        assert_eq!(reg.plan(now), vec![SourceId::Sina]);
        // One probe after the delay, not a request every cycle.
        let after = now + Duration::from_secs(1);
        assert_eq!(reg.plan(after), vec![SourceId::Tencent, SourceId::Sina]);
    }

    #[test]
    fn success_clears_the_block_and_the_error() {
        let mut reg = registry();
        let now = Instant::now();
        reg.record_failure(SourceId::Tencent, now, "boom");
        reg.record_success(SourceId::Tencent);
        assert!(!reg.is_blocked(SourceId::Tencent, now));
        assert_eq!(reg.plan(now), vec![SourceId::Tencent, SourceId::Sina]);
        let report = reg.report(now);
        assert_eq!(report.sources[0].consecutive_failures, 0);
        assert_eq!(report.sources[0].last_error, None);
        // The cumulative failure count survives; only the streak is cleared.
        assert_eq!(report.sources[0].failures, 1);
    }

    #[test]
    fn both_blocked_means_no_request_at_all() {
        let mut reg = registry();
        let now = Instant::now();
        reg.record_failure(SourceId::Tencent, now, "t");
        reg.record_failure(SourceId::Sina, now, "s");
        assert!(reg.plan(now).is_empty());
        reg.record_open_circuit();
        // The wait is the sooner of the two, rounded up.
        assert_eq!(reg.seconds_until_available(now), 2);
        assert_eq!(reg.report(now).open_circuit_skips, 1);
    }

    #[test]
    fn counts_requests_successes_and_skips_separately() {
        let mut reg = registry();
        let now = Instant::now();
        reg.record_request(SourceId::Tencent);
        reg.record_success(SourceId::Tencent);
        reg.record_failure(SourceId::Sina, now, "boom");
        reg.record_blocked_skips(now);

        let report = reg.report(now);
        assert_eq!(report.total_requests, 1);
        assert_eq!(report.last_used, Some("tencent"));
        assert_eq!(report.last_used_name, Some("腾讯"));
        assert_eq!(report.sources[0].requests, 1);
        assert_eq!(report.sources[0].successes, 1);
        assert_eq!(report.sources[1].requests, 0);
        assert_eq!(report.sources[1].failures, 1);
        assert_eq!(report.sources[1].blocked_skips, 1);
        assert_eq!(report.sources[1].last_error.as_deref(), Some("boom"));
    }

    #[test]
    fn blocked_skips_accumulate_while_a_source_is_down() {
        let mut reg = registry();
        let now = Instant::now();
        reg.record_failure(SourceId::Tencent, now, "boom");
        for _ in 0..3 {
            reg.record_blocked_skips(now);
        }
        // Three cycles rode on Sina without touching Tencent once.
        assert_eq!(reg.report(now).sources[0].blocked_skips, 3);
        assert_eq!(reg.report(now).sources[0].requests, 0);
    }
}
