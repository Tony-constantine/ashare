use chrono::Utc;
use rusqlite::{params, Connection};
use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

// Connection is Send but not Sync; wrapping it in a Mutex makes it Tauri-managed state.
pub struct DbState(pub Mutex<Connection>);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchStockRow {
    pub id: i64,
    pub stock_code: String,
    pub market: String,
    pub stock_name: String,
    pub group_name: String,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
}

/// One entry per schema version, applied in order. `PRAGMA user_version`
/// records how many have run, so a later release can add a column by appending
/// an entry instead of relying on `IF NOT EXISTS` to hide the change.
///
/// Reserved for a later phase:
/// ```sql
/// CREATE TABLE alert_rule (id INTEGER PRIMARY KEY AUTOINCREMENT, ...);
/// CREATE TABLE price_snapshot (id INTEGER PRIMARY KEY AUTOINCREMENT, ...);
/// ```
const MIGRATIONS: &[&str] = &[
    // v1 — watchlist
    "CREATE TABLE IF NOT EXISTS watch_stock (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        stock_code TEXT NOT NULL,
        market TEXT NOT NULL,
        stock_name TEXT NOT NULL,
        group_name TEXT NOT NULL DEFAULT '默认',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(market, stock_code)
    );",
    "CREATE TABLE stock_quote_cache (
        market TEXT NOT NULL,
        stock_code TEXT NOT NULL,
        quote_time TEXT NOT NULL,
        payload TEXT NOT NULL,
        PRIMARY KEY(market, stock_code)
    );",
    "CREATE TABLE stock_trend_cache (symbol TEXT PRIMARY KEY, trend_time TEXT NOT NULL, payload TEXT NOT NULL);",
];

pub fn init(app: &AppHandle) -> Result<(), String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    let db_path = dir.join("ashare_codex.db");
    let conn = Connection::open(db_path).map_err(|error| error.to_string())?;
    run_migrations(&conn).map_err(|error| error.to_string())?;
    app.manage(DbState(Mutex::new(conn)));
    Ok(())
}

/// Applies every migration newer than the stored `user_version`. Each version is
/// committed on its own so a failure halfway through leaves a consistent schema.
fn run_migrations(conn: &Connection) -> rusqlite::Result<()> {
    let current: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    for (index, statement) in MIGRATIONS.iter().enumerate().skip(current.max(0) as usize) {
        let version = index as i64 + 1;
        let transaction = conn.unchecked_transaction()?;
        transaction.execute_batch(statement)?;
        // PRAGMA takes no bound parameters; `version` is derived from the
        // compile-time MIGRATIONS index, never from user input.
        transaction.execute_batch(&format!("PRAGMA user_version = {version}"))?;
        transaction.commit()?;
    }
    Ok(())
}

/// True when SQLite rejected a write because a UNIQUE index already holds the
/// key. Callers turn this into a friendly message instead of leaking SQL.
pub fn is_unique_violation(error: &rusqlite::Error) -> bool {
    const SQLITE_CONSTRAINT_UNIQUE: i32 = 2067;
    matches!(
        error,
        rusqlite::Error::SqliteFailure(failure, _)
            if failure.extended_code == SQLITE_CONSTRAINT_UNIQUE
    )
}

fn row_from(sql_row: &rusqlite::Row<'_>) -> rusqlite::Result<WatchStockRow> {
    Ok(WatchStockRow {
        id: sql_row.get("id")?,
        stock_code: sql_row.get("stock_code")?,
        market: sql_row.get("market")?,
        stock_name: sql_row.get("stock_name")?,
        group_name: sql_row.get("group_name")?,
        sort_order: sql_row.get("sort_order")?,
        created_at: sql_row.get("created_at")?,
        updated_at: sql_row.get("updated_at")?,
    })
}

pub fn list_watch(conn: &Connection) -> rusqlite::Result<Vec<WatchStockRow>> {
    let mut statement = conn
        .prepare("SELECT * FROM watch_stock ORDER BY sort_order ASC, id ASC")?;
    let rows = statement.query_map([], row_from)?;
    rows.collect()
}

pub fn exists(conn: &Connection, market: &str, stock_code: &str) -> rusqlite::Result<bool> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM watch_stock WHERE market = ?1 AND stock_code = ?2",
        params![market, stock_code],
        |row| row.get(0),
    )?;
    Ok(count > 0)
}

fn next_sort_order(conn: &Connection) -> rusqlite::Result<i64> {
    let current: Option<i64> =
        conn.query_row("SELECT MAX(sort_order) FROM watch_stock", [], |row| {
            row.get(0)
        })?;
    Ok(current.map(|value| value + 1).unwrap_or(0))
}

pub fn add_watch(
    conn: &Connection,
    market: &str,
    stock_code: &str,
    stock_name: &str,
    group_name: Option<&str>,
) -> rusqlite::Result<WatchStockRow> {
    let now = Utc::now().to_rfc3339();
    let sort_order = next_sort_order(conn)?;
    let group = group_name.unwrap_or("默认");
    conn.execute(
        "INSERT INTO watch_stock
            (stock_code, market, stock_name, group_name, sort_order, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![stock_code, market, stock_name, group, sort_order, now, now],
    )?;
    let id = conn.last_insert_rowid();
    conn.query_row(
        "SELECT * FROM watch_stock WHERE id = ?1",
        params![id],
        row_from,
    )
}

#[derive(Debug, Default)]
pub struct BatchInsertOutcome {
    pub rows: Vec<WatchStockRow>,
    pub duplicates: usize,
}

/// Inserts many watch entries in a single transaction. A row that collides with
/// the UNIQUE index is counted as a duplicate rather than aborting the batch, so
/// an import stays correct even if another window added the same code first.
pub fn add_watch_batch(
    conn: &Connection,
    entries: &[(String, String, String)],
) -> rusqlite::Result<BatchInsertOutcome> {
    let transaction = conn.unchecked_transaction()?;
    let mut outcome = BatchInsertOutcome::default();
    for (market, stock_code, stock_name) in entries {
        match add_watch(conn, market, stock_code, stock_name, None) {
            Ok(row) => outcome.rows.push(row),
            Err(error) if is_unique_violation(&error) => outcome.duplicates += 1,
            Err(error) => return Err(error),
        }
    }
    transaction.commit()?;
    Ok(outcome)
}

pub fn remove_watch(conn: &Connection, id: i64) -> rusqlite::Result<usize> {
    conn.execute("DELETE FROM watch_stock WHERE id = ?1", params![id])
}

pub fn update_sort_order(
    conn: &Connection,
    ordered_ids: &[i64],
) -> rusqlite::Result<()> {
    let now = Utc::now().to_rfc3339();
    // One transaction: a reorder is all-or-nothing, otherwise a failure partway
    // through would leave two rows sharing the same sort_order.
    let transaction = conn.unchecked_transaction()?;
    for (index, id) in ordered_ids.iter().enumerate() {
        transaction.execute(
            "UPDATE watch_stock SET sort_order = ?1, updated_at = ?2 WHERE id = ?3",
            params![index as i64, now, id],
        )?;
    }
    transaction.commit()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_run_once_and_record_user_version() {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, MIGRATIONS.len() as i64);
        // Re-running must be a no-op rather than an error.
        run_migrations(&conn).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM watch_stock", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn batch_insert_is_atomic_and_counts_duplicates() {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let entries = vec![
            ("sh".to_string(), "600519".to_string(), "贵州茅台".to_string()),
            ("sz".to_string(), "000001".to_string(), "平安银行".to_string()),
        ];
        let first = add_watch_batch(&conn, &entries).unwrap();
        assert_eq!(first.rows.len(), 2);
        assert_eq!(first.duplicates, 0);
        assert_eq!(first.rows[0].sort_order, 0);
        assert_eq!(first.rows[1].sort_order, 1);

        // Same codes again: skipped, not duplicated, and not an error.
        let second = add_watch_batch(&conn, &entries).unwrap();
        assert!(second.rows.is_empty());
        assert_eq!(second.duplicates, 2);

        let total: i64 = conn
            .query_row("SELECT COUNT(*) FROM watch_stock", [], |row| row.get(0))
            .unwrap();
        assert_eq!(total, 2);
    }

    #[test]
    fn unique_violation_is_recognized() {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        add_watch(&conn, "sh", "600519", "贵州茅台", None).unwrap();
        let error = add_watch(&conn, "sh", "600519", "贵州茅台", None).unwrap_err();
        assert!(is_unique_violation(&error));
        // The same code on a different market is a distinct row.
        assert!(add_watch(&conn, "sz", "600519", "x", None).is_ok());
    }

    #[test]
    fn reorder_assigns_dense_sort_order() {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();
        let a = add_watch(&conn, "sh", "600519", "贵州茅台", None).unwrap();
        let b = add_watch(&conn, "sz", "000001", "平安银行", None).unwrap();
        update_sort_order(&conn, &[b.id, a.id]).unwrap();
        let rows = list_watch(&conn).unwrap();
        assert_eq!(rows[0].stock_code, "000001");
        assert_eq!(rows[1].stock_code, "600519");
        assert_eq!((rows[0].sort_order, rows[1].sort_order), (0, 1));
    }
}

/// Latest known quote per stock, persisted independently of process lifetime.
pub fn save_quotes(conn: &Connection, quotes: &[crate::providers::stocks::StockQuote]) -> Result<(), String> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    for quote in quotes {
        let payload = serde_json::to_string(quote).map_err(|e| e.to_string())?;
        tx.execute("INSERT INTO stock_quote_cache (market, stock_code, quote_time, payload)
            VALUES (?1, ?2, ?3, ?4) ON CONFLICT(market, stock_code) DO UPDATE SET
            quote_time=excluded.quote_time, payload=excluded.payload
            WHERE excluded.quote_time >= stock_quote_cache.quote_time",
            params![quote.market, quote.stock_code, quote.timestamp, payload]).map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())
}

pub fn load_quotes(conn: &Connection) -> Result<Vec<crate::providers::stocks::StockQuote>, String> {
    let mut stmt = conn.prepare("SELECT q.payload FROM stock_quote_cache q
        JOIN watch_stock w ON w.market=q.market AND w.stock_code=q.stock_code
        ORDER BY w.sort_order, w.id").map_err(|e| e.to_string())?;
    let payloads = stmt.query_map([], |row| row.get::<_, String>(0)).map_err(|e| e.to_string())?;
    let mut quotes = Vec::new();
    for payload in payloads {
        let payload = payload.map_err(|e| e.to_string())?;
        if let Ok(quote) = serde_json::from_str(&payload) { quotes.push(quote); }
    }
    Ok(quotes)
}

#[cfg(test)]
mod quote_cache_tests {
    use super::*;
    use crate::providers::stocks::StockQuote;
    fn quote(at: &str, price: f64) -> StockQuote {
        StockQuote { stock_code: "600519".into(), market: "sh".into(), stock_name: "test".into(),
            price, prev_close: 10.0, open: 10.0, high: price, low: 10.0, change_amount: price-10.0,
            change_pct: (price-10.0)*10.0, volume: 1.0, turnover: 1.0, timestamp: at.into(), is_suspended: false }
    }
    #[test]
    fn latest_quote_survives_reopen_and_older_or_empty_updates() {
        let path = std::env::temp_dir().join(format!("ashare-cache-test-{}-{}.db", std::process::id(), Utc::now().timestamp_nanos_opt().unwrap()));
        {
            let conn=Connection::open(&path).unwrap(); run_migrations(&conn).unwrap();
            add_watch(&conn,"sh","600519","test",None).unwrap();
            save_quotes(&conn,&[quote("2026-11-03 14:59:00",12.0)]).unwrap();
            save_quotes(&conn,&[quote("2026-11-03 10:00:00",11.0)]).unwrap();
            save_quotes(&conn,&[]).unwrap();
        }
        {
            let conn=Connection::open(&path).unwrap(); run_migrations(&conn).unwrap();
            let cached=load_quotes(&conn).unwrap();
            assert_eq!(cached.len(),1); assert_eq!(cached[0].price,12.0);
            assert_eq!(cached[0].timestamp,"2026-11-03 14:59:00");
            let id=list_watch(&conn).unwrap()[0].id;remove_watch(&conn,id).unwrap();
            assert!(load_quotes(&conn).unwrap().is_empty());
        }
        std::fs::remove_file(path).unwrap();
    }
}


pub fn save_trends(conn:&Connection,trends:&[crate::providers::stocks::intraday::IntradayTrend])->Result<(),String>{
    let tx=conn.unchecked_transaction().map_err(|e|e.to_string())?;
    for trend in trends {
        let Some(last)=trend.points.last() else {continue};
        let payload=serde_json::to_string(trend).map_err(|e|e.to_string())?;
        tx.execute("INSERT INTO stock_trend_cache(symbol,trend_time,payload) VALUES(?1,?2,?3) ON CONFLICT(symbol) DO UPDATE SET trend_time=excluded.trend_time,payload=excluded.payload WHERE excluded.trend_time>=stock_trend_cache.trend_time",params![trend.symbol,last.timestamp,payload]).map_err(|e|e.to_string())?;
    }
    tx.commit().map_err(|e|e.to_string())
}
pub fn load_trends(conn:&Connection)->Result<Vec<crate::providers::stocks::intraday::IntradayTrend>,String>{
    let mut stmt=conn.prepare("SELECT t.payload FROM stock_trend_cache t JOIN watch_stock w ON t.symbol=w.market||w.stock_code ORDER BY w.sort_order,w.id").map_err(|e|e.to_string())?;
    let records=stmt.query_map([],|row|row.get::<_,String>(0)).map_err(|e|e.to_string())?;
    let mut trends=Vec::new();for record in records {if let Ok(trend)=serde_json::from_str(&record.map_err(|e|e.to_string())?){trends.push(trend);}}
    Ok(trends)
}

#[cfg(test)]
mod trend_cache_tests {
    use super::*;
    use crate::providers::stocks::intraday::{IntradayTrend,PricePoint};
    #[test]
    fn trend_cache_survives_reopen_rejects_stale_and_follows_watchlist(){
        let path=std::env::temp_dir().join(format!("ashare-trends-{}-{}.db",std::process::id(),Utc::now().timestamp_nanos_opt().unwrap()));
        let trend=|time:&str|IntradayTrend{symbol:"sh600089".into(),date:"2026-11-04".into(),prev_close:18.,points:vec![PricePoint{timestamp:format!("2026-11-04 {time}"),price:17.93}]};
        {let conn=Connection::open(&path).unwrap();run_migrations(&conn).unwrap();add_watch(&conn,"sh","600089","test",None).unwrap();
         save_trends(&conn,&[trend("10:30:00")]).unwrap();save_trends(&conn,&[trend("09:30:00")]).unwrap();save_trends(&conn,&[]).unwrap();}
        {let conn=Connection::open(&path).unwrap();run_migrations(&conn).unwrap();let cached=load_trends(&conn).unwrap();
         assert_eq!(cached.len(),1);assert_eq!(cached[0].points[0].timestamp,"2026-11-04 10:30:00");
         remove_watch(&conn,list_watch(&conn).unwrap()[0].id).unwrap();assert!(load_trends(&conn).unwrap().is_empty());}
        std::fs::remove_file(path).unwrap();
    }
}
