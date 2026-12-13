use crate::error::AppError;
use crate::oauth::{token_store, OAuthToken};
use crate::raycast_extensions::runtime::RaycastRuntimeState;
use crate::search_engine::models::SearchableItem;
use crate::search_engine::SearchState;
use crate::storage::DataStore;
use serde_json::{json, Value};
use std::sync::Arc;
use tauri::{AppHandle, Manager};

pub async fn handle_rpc(
    app: &AppHandle,
    runtime: &Arc<RaycastRuntimeState>,
    extension_id: &str,
    session_id: &str,
    method: &str,
    params: Value,
) -> Result<Value, AppError> {
    match method {
        // ── LocalStorage ──────────────────────────────────────────────────────
        "storage.getItem" => {
            let key = req_str(&params, "key")?;
            let ds = app.state::<DataStore>();
            let conn = ds.conn()?;
            let raw = crate::storage::extension_kv::get(&conn, extension_id, &key)?;
            let value = raw.map(|s| serde_json::from_str::<Value>(&s).unwrap_or(Value::String(s)));
            Ok(json!({ "value": value }))
        }
        "storage.setItem" => {
            let key = req_str(&params, "key")?;
            let val = params.get("value").cloned().unwrap_or(Value::Null);
            let encoded = serde_json::to_string(&val)?;
            let ds = app.state::<DataStore>();
            let conn = ds.conn()?;
            crate::storage::extension_kv::set(&conn, extension_id, &key, &encoded)?;
            Ok(json!({}))
        }
        "storage.removeItem" => {
            let key = req_str(&params, "key")?;
            let ds = app.state::<DataStore>();
            let conn = ds.conn()?;
            crate::storage::extension_kv::delete(&conn, extension_id, &key)?;
            Ok(json!({}))
        }
        "storage.allItems" => {
            let ds = app.state::<DataStore>();
            let conn = ds.conn()?;
            let rows = crate::storage::extension_kv::get_all(&conn, extension_id)?;
            let mut map = serde_json::Map::new();
            for row in rows {
                let v = serde_json::from_str::<Value>(&row.value)
                    .unwrap_or(Value::String(row.value));
                map.insert(row.key, v);
            }
            Ok(json!({ "items": Value::Object(map) }))
        }
        "storage.clear" => {
            let ds = app.state::<DataStore>();
            let conn = ds.conn()?;
            crate::storage::extension_kv::clear(&conn, extension_id)?;
            Ok(json!({}))
        }

        // ── Clipboard ─────────────────────────────────────────────────────────
        "clipboard.copy" => {
            let text = params
                .get("text")
                .and_then(|v| v.as_str())
                .map(ToString::to_string)
                .or_else(|| {
                    params
                        .get("file")
                        .and_then(|v| v.as_str())
                        .map(ToString::to_string)
                })
                .unwrap_or_default();
            tokio::task::spawn_blocking(move || -> Result<(), AppError> {
                let mut cb = arboard::Clipboard::new()
                    .map_err(|e| AppError::Platform(format!("Clipboard unavailable: {e}")))?;
                cb.set_text(text)
                    .map_err(|e| AppError::Platform(format!("Clipboard copy failed: {e}")))?;
                Ok(())
            })
            .await
            .map_err(|e| AppError::Other(e.to_string()))??;
            Ok(json!({}))
        }
        "clipboard.paste" => {
            let text = params
                .get("text")
                .and_then(|v| v.as_str())
                .map(ToString::to_string)
                .or_else(|| {
                    params
                        .get("file")
                        .and_then(|v| v.as_str())
                        .map(ToString::to_string)
                })
                .unwrap_or_default();
            tokio::task::spawn_blocking(move || -> Result<(), AppError> {
                let mut cb = arboard::Clipboard::new()
                    .map_err(|e| AppError::Platform(format!("Clipboard unavailable: {e}")))?;
                cb.set_text(text)
                    .map_err(|e| AppError::Platform(format!("Clipboard set failed: {e}")))?;
                crate::commands::input::simulate_paste();
                Ok(())
            })
            .await
            .map_err(|e| AppError::Other(e.to_string()))??;
            Ok(json!({}))
        }
        "clipboard.read" | "clipboard.readText" => {
            let text = tokio::task::spawn_blocking(move || -> Option<String> {
                let mut cb = arboard::Clipboard::new().ok()?;
                cb.get_text().ok()
            })
            .await
            .map_err(|e| AppError::Other(e.to_string()))?;
            if method == "clipboard.read" {
                Ok(json!({ "text": text.unwrap_or_default() }))
            } else {
                Ok(json!({ "text": text }))
            }
        }
        "clipboard.clear" => {
            tokio::task::spawn_blocking(move || -> Result<(), AppError> {
                let mut cb = arboard::Clipboard::new()
                    .map_err(|e| AppError::Platform(format!("Clipboard unavailable: {e}")))?;
                cb.clear()
                    .map_err(|e| AppError::Platform(format!("Clipboard clear failed: {e}")))?;
                Ok(())
            })
            .await
            .map_err(|e| AppError::Other(e.to_string()))??;
            Ok(json!({}))
        }

        // ── Opener / Finder / Trash ───────────────────────────────────────────
        "opener.open" => {
            let target = req_str(&params, "target")?;
            let application = params
                .get("application")
                .and_then(|v| v.as_str())
                .map(ToString::to_string);
            crate::opener_service::open_link(app, &target, application.as_deref())?;
            Ok(json!({}))
        }
        "opener.showInFinder" => {
            let path = req_str(&params, "path")?;
            #[cfg(target_os = "macos")]
            {
                std::process::Command::new("open")
                    .args(["-R", &path])
                    .spawn()
                    .map_err(|e| AppError::Platform(format!("Failed to reveal in Finder: {e}")))?;
            }
            #[cfg(not(target_os = "macos"))]
            {
                if let Some(parent) = std::path::Path::new(&path).parent() {
                    let _ = crate::opener_service::open_link(
                        app,
                        &parent.to_string_lossy(),
                        None,
                    );
                }
            }
            Ok(json!({}))
        }
        "opener.trash" => {
            let paths = params
                .get("paths")
                .and_then(|v| v.as_array())
                .ok_or_else(|| AppError::Validation("paths array required".into()))?;
            for p in paths {
                if let Some(path_str) = p.as_str() {
                    #[cfg(target_os = "macos")]
                    {
                        let escaped = path_str.replace('"', "\\\"");
                        let script = format!("tell application \"Finder\" to delete POSIX file \"{escaped}\"");
                        let _ = std::process::Command::new("osascript")
                            .args(["-e", &script])
                            .output();
                    }
                    #[cfg(not(target_os = "macos"))]
                    {
                        let p = std::path::Path::new(path_str);
                        if p.is_dir() {
                            let _ = std::fs::remove_dir_all(p);
                        } else if p.exists() {
                            let _ = std::fs::remove_file(p);
                        }
                    }
                }
            }
            Ok(json!({}))
        }

        // ── Applications ──────────────────────────────────────────────────────
        "applications.list" => {
            let search_state = app.state::<Arc<SearchState>>();
            let apps: Vec<Value> = search_state
                .items
                .read()
                .map_err(|_| AppError::Lock)?
                .iter()
                .filter_map(|item| match item {
                    SearchableItem::Application(a) => Some(json!({
                        "name": a.name,
                        "path": a.path,
                        "bundleId": a.bundle_id,
                    })),
                    _ => None,
                })
                .collect();
            Ok(json!({ "applications": apps }))
        }
        "applications.default" => {
            let search_state = app.state::<Arc<SearchState>>();
            let first = search_state
                .items
                .read()
                .map_err(|_| AppError::Lock)?
                .iter()
                .find_map(|item| match item {
                    SearchableItem::Application(a) => Some(json!({
                        "name": a.name,
                        "path": a.path,
                        "bundleId": a.bundle_id,
                    })),
                    _ => None,
                })
                .unwrap_or_else(|| json!({ "name": "Finder", "path": "/System/Library/CoreServices/Finder.app" }));
            Ok(first)
        }
        "applications.frontmost" => {
            let fm = crate::application::service::get_frontmost_application()?;
            match fm {
                Some(a) => Ok(json!({
                    "name": a.name,
                    "path": a.path,
                    "bundleId": a.bundle_id,
                })),
                None => Err(AppError::NotFound("No frontmost application".into())),
            }
        }

        // ── Selection ─────────────────────────────────────────────────────────
        "selection.text" => {
            let text = crate::selection::service::get_selected_text()
                .await
                .map_err(AppError::from)?
                .unwrap_or_default();
            Ok(json!({ "text": text }))
        }
        "selection.finderItems" => {
            let paths = crate::selection::service::get_selected_finder_items(app)
                .await
                .map_err(AppError::from)?;
            let items: Vec<Value> = paths.into_iter().map(|p| json!({ "path": p })).collect();
            Ok(json!({ "items": items }))
        }

        // ── HUD, Toast, Confirm, Window, Preferences, Command ─────────────────
        "hud.show" => {
            let title = req_str(&params, "title")?;
            let (tx, rx) = tokio::sync::oneshot::channel();
            let app_clone = app.clone();
            app.run_on_main_thread(move || {
                let res = crate::hud_window::service::show(&app_clone, title, 1800, false, None);
                let _ = tx.send(res);
            })
            .map_err(|e| AppError::Platform(format!("HUD main-thread dispatch failed: {e}")))?;
            rx.await
                .map_err(|_| AppError::Platform("HUD main-thread reply dropped".into()))??;
            Ok(json!({}))
        }
        "toast.show" | "toast.hide" => {
            crate::event_bridge::bridge_emit(
                app,
                "meridian:raycast:toast",
                json!({
                    "action": if method == "toast.hide" { "hide" } else { "show" },
                    "sessionId": session_id,
                    "extensionId": extension_id,
                    "toast": params,
                }),
            );
            Ok(json!({}))
        }
        "alert.confirm" => {
            let confirm_id = uuid::Uuid::new_v4().to_string();
            let rx = runtime.register_confirm(&confirm_id)?;
            let mut payload = params;
            if let Some(obj) = payload.as_object_mut() {
                obj.insert("confirmId".into(), json!(confirm_id));
                obj.insert("sessionId".into(), json!(session_id));
                obj.insert("extensionId".into(), json!(extension_id));
            }
            crate::event_bridge::bridge_emit(app, "meridian:raycast:confirm", payload);
            let confirmed = rx.await.unwrap_or(false);
            Ok(json!({ "confirmed": confirmed }))
        }
        "window.close" | "window.popToRoot" | "window.clearSearchBar" | "preferences.open"
        | "command.launch" | "command.updateMetadata" => {
            crate::event_bridge::bridge_emit(
                app,
                "meridian:raycast:host-action",
                json!({
                    "method": method,
                    "sessionId": session_id,
                    "extensionId": extension_id,
                    "params": params,
                }),
            );
            Ok(json!({}))
        }

        // ── OAuth ─────────────────────────────────────────────────────────────
        "oauth.getTokens" => {
            let provider_id = req_str(&params, "providerId")?;
            let ds = app.state::<DataStore>();
            let conn = ds.conn()?;
            let token = token_store::get_token(app, &conn, extension_id, &provider_id)?;
            let now = chrono::Utc::now().timestamp();
            let mapped = token.map(|t| {
                let expires_in = t.expires_at.map(|exp| (exp - now).max(0));
                json!({
                    "access_token": t.access_token,
                    "refresh_token": t.refresh_token,
                    "expires_in": expires_in,
                    "updatedAt": now * 1000,
                    "scope": t.scopes.join(" "),
                })
            });
            Ok(json!({ "tokens": mapped }))
        }
        "oauth.setTokens" => {
            let provider_id = req_str(&params, "providerId")?;
            let tok_val = params
                .get("tokens")
                .ok_or_else(|| AppError::Validation("tokens required".into()))?;
            let access_token = tok_val
                .get("access_token")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string();
            let refresh_token = tok_val
                .get("refresh_token")
                .and_then(|v| v.as_str())
                .map(ToString::to_string);
            let scopes = tok_val
                .get("scope")
                .and_then(|v| v.as_str())
                .map(|s| s.split_whitespace().map(ToString::to_string).collect())
                .unwrap_or_default();
            let expires_at = tok_val
                .get("expires_in")
                .and_then(|v| v.as_i64())
                .map(|secs| chrono::Utc::now().timestamp() + secs);
            let token = OAuthToken {
                access_token,
                refresh_token,
                token_type: "Bearer".to_string(),
                scopes,
                expires_at,
            };
            let ds = app.state::<DataStore>();
            let conn = ds.conn()?;
            token_store::store_token(app, &conn, extension_id, &provider_id, &token)?;
            Ok(json!({}))
        }
        "oauth.removeTokens" => {
            let provider_id = req_str(&params, "providerId")?;
            let ds = app.state::<DataStore>();
            let conn = ds.conn()?;
            token_store::delete_token(&conn, extension_id, &provider_id)?;
            Ok(json!({}))
        }
        "oauth.authorize" => {
            let url = req_str(&params, "url")?;
            let state = params
                .get("state")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .or_else(|| {
                    url::Url::parse(&url).ok().and_then(|parsed| {
                        parsed.query_pairs().find_map(|(k, v)| {
                            if k == "state" && !v.is_empty() {
                                Some(v.into_owned())
                            } else {
                                None
                            }
                        })
                    })
                });

            if crate::raycast_extensions::deeplink::is_raycast_deeplink_enabled(app) {
                if let Some(state_val) = state {
                    let rx = runtime.register_oauth(&state_val)?;
                    if let Err(err) = crate::opener_service::open_link(app, &url, None) {
                        runtime.cancel_oauth(&state_val);
                        return Err(err);
                    }
                    match tokio::time::timeout(std::time::Duration::from_secs(180), rx).await {
                        Ok(Ok(code)) => return Ok(json!({ "authorizationCode": code })),
                        Ok(Err(_)) => {
                            return Err(AppError::Other("OAuth authorization was cancelled".into()));
                        }
                        Err(_) => {
                            runtime.cancel_oauth(&state_val);
                            return Err(AppError::Other(
                                "OAuth sign-in timed out after 180s".into(),
                            ));
                        }
                    }
                }
            }

            crate::opener_service::open_link(app, &url, None)?;
            Err(AppError::Other(
                "Interactive OAuth browser redirect opened; complete sign-in in browser".into(),
            ))
        }

        // ── AI ────────────────────────────────────────────────────────────────
        "ai.ask" => Err(AppError::Validation(
            "Raycast AI.ask is not bridged to an extension provider; configure an Meridian Agent instead".into(),
        )),

        other => Err(AppError::Validation(format!(
            "Unsupported Raycast host RPC method: {other}"
        ))),
    }
}

fn req_str(params: &Value, key: &str) -> Result<String, AppError> {
    params
        .get(key)
        .and_then(|v| v.as_str())
        .map(ToString::to_string)
        .ok_or_else(|| AppError::Validation(format!("Missing string param '{key}'")))
}
