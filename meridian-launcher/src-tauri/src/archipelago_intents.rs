//! Runtime integration with Archipelago's Action Intents Bridge (`127.0.0.1:4848`).
//!
//! Exposes extension-declared commands and live widget metrics from Archipelago inside
//! Meridian using the shared local bearer token (`control.token`), degrading cleanly when
//! Archipelago is offline. The SSE metric stream is active ONLY while Meridian requests it.

use crate::archipelago_icons::read_archipelago_control_token;
use crate::error::AppError;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::watch;

const ARCHIPELAGO_API_BASE: &str = "http://127.0.0.1:4848";
const REST_TIMEOUT: Duration = Duration::from_millis(750);
const INVOKE_TIMEOUT: Duration = Duration::from_secs(11);

pub const EVENT_INTENT_METRIC: &str = "meridian:archipelago:intent-metric";
pub const EVENT_INTENTS_CHANGED: &str = "meridian:archipelago:intents-changed";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ArchipelagoIntentsCatalogResponse {
    #[serde(default)]
    pub revision: u64,
    #[serde(default)]
    pub meridian_detected: bool,
    #[serde(default)]
    pub intents: Vec<Value>,
}

pub struct ArchipelagoIntentsState {
    rest_client: reqwest::Client,
    invoke_client: reqwest::Client,
    stream_client: reqwest::Client,
    cached_revision: AtomicU64,
    stream_cancel: Mutex<Option<watch::Sender<bool>>>,
}

impl Default for ArchipelagoIntentsState {
    fn default() -> Self {
        Self::new()
    }
}

impl ArchipelagoIntentsState {
    pub fn new() -> Self {
        let rest_client = reqwest::Client::builder()
            .connect_timeout(REST_TIMEOUT)
            .timeout(REST_TIMEOUT)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        let invoke_client = reqwest::Client::builder()
            .connect_timeout(REST_TIMEOUT)
            .timeout(INVOKE_TIMEOUT)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        let stream_client = reqwest::Client::builder()
            .connect_timeout(REST_TIMEOUT)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            rest_client,
            invoke_client,
            stream_client,
            cached_revision: AtomicU64::new(0),
            stream_cancel: Mutex::new(None),
        }
    }

    pub fn stop_stream(&self) {
        if let Ok(mut guard) = self.stream_cancel.lock() {
            if let Some(tx) = guard.take() {
                let _ = tx.send(true);
            }
        }
    }

    pub fn is_streaming(&self) -> bool {
        self.stream_cancel
            .lock()
            .map(|g| g.is_some())
            .unwrap_or(false)
    }
}

fn validate_identifier(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    bytes.len() >= 2
        && bytes.len() <= 128
        && !raw.contains("..")
        && bytes
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedSseFrame {
    event: String,
    data: String,
}

fn parse_sse_block(block: &str) -> Option<ParsedSseFrame> {
    let mut event = "message".to_string();
    let mut data_lines = Vec::new();
    for line in block.lines() {
        let trimmed = line.trim_end_matches('\r');
        if let Some(rest) = trimmed.strip_prefix("event:") {
            event = rest.trim().to_string();
        } else if let Some(rest) = trimmed.strip_prefix("data:") {
            data_lines.push(rest.trim_start().to_string());
        }
    }
    if data_lines.is_empty() {
        return None;
    }
    Some(ParsedSseFrame {
        event,
        data: data_lines.join("\n"),
    })
}

fn build_stream_url(intent_keys: Option<&[String]>) -> String {
    match intent_keys {
        Some(keys) if !keys.is_empty() => {
            let joined = keys
                .iter()
                .filter(|k| !k.trim().is_empty())
                .cloned()
                .collect::<Vec<_>>()
                .join(",");
            if joined.is_empty() {
                format!("{ARCHIPELAGO_API_BASE}/api/v1/intents/stream")
            } else {
                format!("{ARCHIPELAGO_API_BASE}/api/v1/intents/stream?intents={joined}")
            }
        }
        _ => format!("{ARCHIPELAGO_API_BASE}/api/v1/intents/stream"),
    }
}

#[tauri::command]
pub async fn archipelago_intents_list(
    state: State<'_, Arc<ArchipelagoIntentsState>>,
) -> Result<ArchipelagoIntentsCatalogResponse, AppError> {
    let Some(token) = read_archipelago_control_token() else {
        return Ok(ArchipelagoIntentsCatalogResponse::default());
    };
    let url = format!("{ARCHIPELAGO_API_BASE}/api/v1/intents");
    let resp = match state.rest_client.get(&url).bearer_auth(&token).send().await {
        Ok(r) if r.status().is_success() => r,
        _ => return Ok(ArchipelagoIntentsCatalogResponse::default()),
    };
    let parsed: ArchipelagoIntentsCatalogResponse = resp.json().await.unwrap_or_default();
    state
        .cached_revision
        .store(parsed.revision, Ordering::Relaxed);
    Ok(parsed)
}

#[tauri::command]
pub async fn archipelago_intents_invoke(
    state: State<'_, Arc<ArchipelagoIntentsState>>,
    extension_id: String,
    intent_id: String,
    query: Option<String>,
) -> Result<Value, AppError> {
    if !validate_identifier(&extension_id) || !validate_identifier(&intent_id) {
        return Err(AppError::Other(
            "Invalid Archipelago intent identifier".into(),
        ));
    }
    let token = read_archipelago_control_token()
        .ok_or_else(|| AppError::Other("Archipelago control token unavailable".into()))?;
    let url = format!("{ARCHIPELAGO_API_BASE}/api/v1/intents/{extension_id}/{intent_id}/invoke");
    let body = serde_json::json!({
        "query": query,
        "consumer": "meridian"
    });
    let resp = state
        .invoke_client
        .post(&url)
        .bearer_auth(&token)
        .header("content-type", "application/json")
        .json(&body)
        .send()
        .await
        .map_err(|e| AppError::Other(format!("Archipelago bridge unreachable: {e}")))?;
    let status = resp.status();
    let payload: Value = resp
        .json()
        .await
        .unwrap_or_else(|_| serde_json::json!({ "ok": false, "error": "Invalid response" }));
    if !status.is_success() {
        let msg = payload
            .get("error")
            .and_then(Value::as_str)
            .unwrap_or("Archipelago intent invocation failed");
        return Err(AppError::Other(msg.to_string()));
    }
    Ok(payload)
}

#[tauri::command]
pub async fn archipelago_intents_start_stream(
    app: AppHandle,
    state: State<'_, Arc<ArchipelagoIntentsState>>,
    intent_keys: Option<Vec<String>>,
) -> Result<(), AppError> {
    state.stop_stream();
    let Some(token) = read_archipelago_control_token() else {
        return Ok(());
    };
    let (cancel_tx, mut cancel_rx) = watch::channel(false);
    if let Ok(mut guard) = state.stream_cancel.lock() {
        *guard = Some(cancel_tx);
    }

    let url = build_stream_url(intent_keys.as_deref());
    let client = state.stream_client.clone();
    let state_ref = state.inner().clone();

    tokio::spawn(async move {
        let req = client
            .get(&url)
            .bearer_auth(&token)
            .header("accept", "text/event-stream");
        let resp = tokio::select! {
            _ = cancel_rx.changed() => return,
            res = req.send() => match res {
                Ok(r) if r.status().is_success() => r,
                _ => {
                    state_ref.stop_stream();
                    return;
                }
            }
        };

        use futures_util::StreamExt;
        let mut stream = resp.bytes_stream();
        let mut buffer = String::new();
        loop {
            tokio::select! {
                _ = cancel_rx.changed() => break,
                chunk = stream.next() => match chunk {
                    Some(Ok(bytes)) => {
                        buffer.push_str(&String::from_utf8_lossy(&bytes));
                        while let Some(idx) = buffer.find("\n\n") {
                            let block = buffer[..idx].to_string();
                            buffer.drain(..idx + 2);
                            if let Some(frame) = parse_sse_block(&block) {
                                if let Ok(val) = serde_json::from_str::<Value>(&frame.data) {
                                    match frame.event.as_str() {
                                        "metric" => {
                                            let _ = app.emit(EVENT_INTENT_METRIC, val);
                                        }
                                        "catalog" => {
                                            let _ = app.emit(EVENT_INTENTS_CHANGED, val);
                                        }
                                        _ => {}
                                    }
                                }
                            }
                        }
                        if buffer.len() > 262_144 {
                            buffer.clear();
                        }
                    }
                    _ => break,
                }
            }
        }
        state_ref.stop_stream();
    });

    Ok(())
}

#[tauri::command]
pub fn archipelago_intents_stop_stream(state: State<'_, Arc<ArchipelagoIntentsState>>) {
    state.stop_stream();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_identifiers_strictly() {
        assert!(validate_identifier("com.archipelago.system-monitor"));
        assert!(validate_identifier("network.ip_addresses"));
        assert!(!validate_identifier("../etc/passwd"));
        assert!(!validate_identifier("a"));
        assert!(!validate_identifier("bad id"));
    }

    #[test]
    fn parses_sse_blocks_and_builds_filtered_url() {
        let block = "event: metric\ndata: {\"extensionId\":\"com.archipelago.system-monitor\"}\r\n";
        let frame = parse_sse_block(block).expect("valid SSE frame");
        assert_eq!(frame.event, "metric");
        assert!(frame.data.contains("system-monitor"));

        assert_eq!(
            build_stream_url(Some(&["a:cpu".into(), "a:gpu".into()])),
            "http://127.0.0.1:4848/api/v1/intents/stream?intents=a:cpu,a:gpu"
        );
        assert_eq!(
            build_stream_url(None),
            "http://127.0.0.1:4848/api/v1/intents/stream"
        );
    }

    #[test]
    fn stop_stream_clears_active_sender() {
        let state = ArchipelagoIntentsState::new();
        let (tx, _rx) = watch::channel(false);
        *state.stream_cancel.lock().unwrap() = Some(tx);
        assert!(state.is_streaming());
        state.stop_stream();
        assert!(!state.is_streaming());
    }
}
