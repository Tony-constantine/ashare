use crate::providers::codex::CodexUsageSnapshot;

#[tauri::command]
pub async fn get_codex_snapshot() -> Result<CodexUsageSnapshot, String> {
    tauri::async_runtime::spawn_blocking(crate::providers::codex::fetch_usage)
        .await
        .map_err(|_| "The local usage provider stopped unexpectedly".to_string())?
        .map_err(|error| error.to_string())
}
