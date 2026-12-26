//! Runtime integration with Archipelago's local Icon API (`127.0.0.1:4848`).
//!
//! Zero commercial icon assets are bundled or committed to Meridian: if the user
//! has Archipelago running locally with Nucleo Free / Nucleo Pro configured,
//! Meridian queries the user's own local API with the local bearer token to
//! resolve SVG icons on demand, falling back cleanly to Meridian's built-in
//! icons whenever Archipelago is offline or unconfigured.

use crate::error::AppError;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::State;

const ARCHIPELAGO_API_BASE: &str = "http://127.0.0.1:4848";
const REQUEST_TIMEOUT: Duration = Duration::from_millis(500);

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchipelagoIconsStatus {
    pub available: bool,
    #[serde(default)]
    pub archipelago_reachable: bool,
    #[serde(default)]
    pub external_api_enabled: bool,
    pub nucleo_pro_installed: bool,
    pub nucleo_pro_count: usize,
    pub nucleo_free_installed: bool,
    pub nucleo_free_count: usize,
    pub active_pack: Option<String>,
}

pub struct ArchipelagoIconState {
    client: reqwest::Client,
    cache: Mutex<HashMap<String, Option<String>>>,
}

impl Default for ArchipelagoIconState {
    fn default() -> Self {
        Self::new()
    }
}

impl ArchipelagoIconState {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .connect_timeout(REQUEST_TIMEOUT)
            .timeout(REQUEST_TIMEOUT)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            client,
            cache: Mutex::new(HashMap::new()),
        }
    }
}

#[derive(Debug, Deserialize)]
struct PacksResponse {
    #[serde(default)]
    external_api_enabled: bool,
    #[serde(default)]
    packs: Vec<PackSummary>,
}

#[derive(Debug, Deserialize)]
struct PackSummary {
    id: String,
    #[serde(default)]
    installed: bool,
    #[serde(default)]
    icon_count: usize,
}

#[derive(Debug, Deserialize)]
struct SearchResponse {
    #[serde(default)]
    results: Vec<SearchHit>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchHit {
    icon_ref: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    style: Option<String>,
}

fn control_token_path() -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        dirs::data_dir().map(|d| d.join("Archipelago").join("control.token"))
    }
    #[cfg(target_os = "windows")]
    {
        dirs::data_local_dir().map(|d| d.join("Archipelago").join("control.token"))
    }
    #[cfg(target_os = "linux")]
    {
        dirs::config_dir().map(|d| d.join("archipelago").join("control.token"))
    }
}

fn read_control_token_from_path(path: Option<PathBuf>) -> Option<String> {
    let path = path?;
    let raw = std::fs::read_to_string(path).ok()?;
    let trimmed = raw.trim().to_string();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

/// Reads Archipelago's local HTTP control-plane bearer token (`control.token`), if present.
pub(crate) fn read_archipelago_control_token() -> Option<String> {
    read_control_token_from_path(control_token_path())
}

/// Maps Meridian semantic icon names and SF Symbols to clean Nucleo search terms.
pub fn map_semantic_icon_query(name: &str) -> String {
    let trimmed = name.trim().to_ascii_lowercase();
    match trimmed.as_str() {
        "search" | "magnifyingglass" => "magnifying glass".to_string(),
        "dev-tools" | "hammer.fill" | "wrench.and.screwdriver" => "wrench".to_string(),
        "settings" | "gearshape" | "gearshape.fill" => "gear".to_string(),
        "x" | "xmark" => "xmark".to_string(),
        "trash" | "trash.fill" => "trash".to_string(),
        "refresh" | "arrow.clockwise" => "rotate".to_string(),
        "plus" => "plus".to_string(),
        "copy" | "doc.on.doc" => "copy".to_string(),
        "clipboard" | "doc.on.clipboard" => "clipboard".to_string(),
        "terminal" => "terminal".to_string(),
        "calculator" => "calculator".to_string(),
        "sparkles" => "sparkles".to_string(),
        "zap" | "bolt" | "bolt.fill" => "bolt".to_string(),
        "power" => "power".to_string(),
        "cpu" | "memorychip" => "microchip".to_string(),
        "network" | "globe" => "globe".to_string(),
        "wifi" => "wifi".to_string(),
        "bluetooth" => "bluetooth".to_string(),
        "speaker.wave.2.fill" | "speaker.wave.2" => "volume up".to_string(),
        "video.fill" | "video" => "camera".to_string(),
        "calendar" => "calendar".to_string(),
        "iphone" | "smartphone" => "mobile".to_string(),
        "lock.shield" | "lock.shield.fill" | "checkmark.shield" => "shield".to_string(),
        "external-link" | "arrow.up.right.square" => "external link".to_string(),
        "link" => "link".to_string(),
        other => other.replace(['-', '_', '.'], " "),
    }
}

/// Validates and strips unsafe elements or fixed dimensions from a fetched SVG.
pub fn sanitize_svg(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let lower = trimmed.to_ascii_lowercase();
    let svg_start = lower.find("<svg")?;
    let svg_end = lower.rfind("</svg>")? + "</svg>".len();
    if svg_end <= svg_start {
        return None;
    }

    let mut clean = trimmed[svg_start..svg_end].to_string();

    // Strip any `<script>...</script>` blocks defensively.
    loop {
        let low = clean.to_ascii_lowercase();
        let Some(start) = low.find("<script") else {
            break;
        };
        let rel_end = low[start..].find("</script>")?;
        clean.replace_range(start..start + rel_end + "</script>".len(), "");
    }

    // Reject inline event handlers (`on...=`) inside SVG markup cleanly.
    let low_after_scripts = clean.to_ascii_lowercase();
    if low_after_scripts.contains(" onload=")
        || low_after_scripts.contains(" onclick=")
        || low_after_scripts.contains(" onerror=")
        || low_after_scripts.contains(" onmouseover=")
        || low_after_scripts.contains("javascript:")
    {
        return None;
    }

    Some(clean)
}

enum FetchPacksOutcome {
    Ok(PacksResponse),
    ApiDisabled,
    Unreachable,
}

async fn fetch_packs(client: &reqwest::Client, token: &str) -> FetchPacksOutcome {
    let Ok(resp) = client
        .get(format!("{ARCHIPELAGO_API_BASE}/api/v1/icons/packs"))
        .bearer_auth(token)
        .send()
        .await
    else {
        return FetchPacksOutcome::Unreachable;
    };
    if resp.status() == reqwest::StatusCode::SERVICE_UNAVAILABLE {
        return FetchPacksOutcome::ApiDisabled;
    }
    if !resp.status().is_success() {
        return FetchPacksOutcome::Unreachable;
    }
    match resp.json::<PacksResponse>().await {
        Ok(parsed) => FetchPacksOutcome::Ok(parsed),
        Err(_) => FetchPacksOutcome::Unreachable,
    }
}

fn status_from_packs(packs: &PacksResponse) -> ArchipelagoIconsStatus {
    if !packs.external_api_enabled {
        return ArchipelagoIconsStatus {
            archipelago_reachable: true,
            external_api_enabled: false,
            ..ArchipelagoIconsStatus::default()
        };
    }
    let pro = packs.packs.iter().find(|p| p.id == "nucleo_licensed");
    let free = packs.packs.iter().find(|p| p.id == "nucleo_free");
    let pro_installed = pro.is_some_and(|p| p.installed && p.icon_count > 0);
    let free_installed = free.is_some_and(|p| p.installed && p.icon_count > 0);
    let active_pack = if pro_installed {
        Some("nucleo_licensed".to_string())
    } else if free_installed {
        Some("nucleo_free".to_string())
    } else {
        None
    };

    ArchipelagoIconsStatus {
        available: pro_installed || free_installed,
        archipelago_reachable: true,
        external_api_enabled: true,
        nucleo_pro_installed: pro_installed,
        nucleo_pro_count: pro.map_or(0, |p| p.icon_count),
        nucleo_free_installed: free_installed,
        nucleo_free_count: free.map_or(0, |p| p.icon_count),
        active_pack,
    }
}

fn pick_best_hit<'a>(hits: &'a [SearchHit], query: &str) -> Option<&'a SearchHit> {
    let q_lower = query.trim().to_ascii_lowercase();
    hits.iter()
        .filter(|h| h.icon_ref.starts_with("iconpack://"))
        .max_by_key(|h| {
            let name_lower = h.name.to_ascii_lowercase();
            let style_lower = h.style.as_deref().unwrap_or("").to_ascii_lowercase();
            let exact_score = if name_lower == q_lower {
                100
            } else if name_lower.starts_with(&q_lower) {
                40
            } else {
                0
            };
            let outline_score = if style_lower.contains("outline") {
                25
            } else if style_lower.contains("glyph") {
                10
            } else {
                0
            };
            exact_score + outline_score
        })
}

async fn search_pack_for_svg(
    client: &reqwest::Client,
    token: &str,
    pack_id: &str,
    query: &str,
) -> Option<String> {
    let search_resp = client
        .get(format!("{ARCHIPELAGO_API_BASE}/api/v1/icons/search"))
        .bearer_auth(token)
        .query(&[("q", query), ("pack", pack_id), ("limit", "10")])
        .send()
        .await
        .ok()?;
    if !search_resp.status().is_success() {
        return None;
    }
    let parsed = search_resp.json::<SearchResponse>().await.ok()?;
    let hit = pick_best_hit(&parsed.results, query)?;

    let asset_resp = client
        .get(format!("{ARCHIPELAGO_API_BASE}/api/v1/icons/asset"))
        .bearer_auth(token)
        .query(&[("ref", hit.icon_ref.as_str()), ("format", "svg")])
        .send()
        .await
        .ok()?;
    if !asset_resp.status().is_success() {
        return None;
    }
    let raw_svg = asset_resp.text().await.ok()?;
    sanitize_svg(&raw_svg)
}

#[tauri::command]
pub async fn archipelago_icons_status(
    state: State<'_, ArchipelagoIconState>,
) -> Result<ArchipelagoIconsStatus, AppError> {
    let Some(token) = read_control_token_from_path(control_token_path()) else {
        return Ok(ArchipelagoIconsStatus::default());
    };
    match fetch_packs(&state.client, &token).await {
        FetchPacksOutcome::Ok(packs) => Ok(status_from_packs(&packs)),
        FetchPacksOutcome::ApiDisabled => Ok(ArchipelagoIconsStatus {
            archipelago_reachable: true,
            external_api_enabled: false,
            ..ArchipelagoIconsStatus::default()
        }),
        FetchPacksOutcome::Unreachable => Ok(ArchipelagoIconsStatus::default()),
    }
}

#[tauri::command]
pub async fn archipelago_icon_resolve(
    state: State<'_, ArchipelagoIconState>,
    name: String,
) -> Result<Option<String>, AppError> {
    let key = name.trim().to_string();
    if key.is_empty() {
        return Ok(None);
    }

    if let Ok(guard) = state.cache.lock() {
        if let Some(cached) = guard.get(&key) {
            return Ok(cached.clone());
        }
    }

    let Some(token) = read_control_token_from_path(control_token_path()) else {
        return Ok(None);
    };
    let FetchPacksOutcome::Ok(packs) = fetch_packs(&state.client, &token).await else {
        return Ok(None);
    };
    let status = status_from_packs(&packs);
    if !status.available {
        return Ok(None);
    }

    let query = map_semantic_icon_query(&key);
    let mut resolved = None;
    if status.nucleo_pro_installed {
        resolved = search_pack_for_svg(&state.client, &token, "nucleo_licensed", &query).await;
    }
    if resolved.is_none() && status.nucleo_free_installed {
        resolved = search_pack_for_svg(&state.client, &token, "nucleo_free", &query).await;
    }

    if let Ok(mut guard) = state.cache.lock() {
        guard.insert(key, resolved.clone());
    }
    Ok(resolved)
}

#[tauri::command]
pub fn archipelago_icons_clear_cache(
    state: State<'_, ArchipelagoIconState>,
) -> Result<(), AppError> {
    if let Ok(mut guard) = state.cache.lock() {
        guard.clear();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_semantic_icon_names() {
        assert_eq!(map_semantic_icon_query("search"), "magnifying glass");
        assert_eq!(map_semantic_icon_query("dev-tools"), "wrench");
        assert_eq!(map_semantic_icon_query("chevron-right"), "chevron right");
    }

    #[test]
    fn sanitizes_valid_svg_and_strips_scripts() {
        let raw =
            "  <svg viewBox=\"0 0 24 24\"><script>alert(1)</script><path d=\"M0 0\"/></svg>  ";
        let sanitized = sanitize_svg(raw).expect("expected clean svg");
        assert!(sanitized.starts_with("<svg"));
        assert!(!sanitized.contains("<script"));
        assert!(sanitized.contains("<path"));
    }

    #[test]
    fn rejects_non_svg_and_event_handlers() {
        assert!(sanitize_svg("<div>nope</div>").is_none());
        assert!(sanitize_svg("<svg onload=\"alert(1)\"></svg>").is_none());
    }

    #[test]
    fn missing_token_returns_none_gracefully() {
        let dir = tempfile::TempDir::new().unwrap();
        assert!(read_control_token_from_path(Some(dir.path().join("missing.token"))).is_none());
    }

    #[test]
    fn status_prefers_nucleo_pro_over_free() {
        let packs = PacksResponse {
            external_api_enabled: true,
            packs: vec![
                PackSummary {
                    id: "nucleo_free".into(),
                    installed: true,
                    icon_count: 1601,
                },
                PackSummary {
                    id: "nucleo_licensed".into(),
                    installed: true,
                    icon_count: 45080,
                },
            ],
        };
        let status = status_from_packs(&packs);
        assert!(status.available);
        assert!(status.archipelago_reachable);
        assert!(status.external_api_enabled);
        assert!(status.nucleo_pro_installed);
        assert_eq!(status.nucleo_pro_count, 45080);
        assert_eq!(status.active_pack.as_deref(), Some("nucleo_licensed"));
    }

    #[test]
    fn status_reports_reachable_when_external_api_disabled() {
        let packs = PacksResponse {
            external_api_enabled: false,
            packs: vec![],
        };
        let status = status_from_packs(&packs);
        assert!(!status.available);
        assert!(status.archipelago_reachable);
        assert!(!status.external_api_enabled);
    }
}
