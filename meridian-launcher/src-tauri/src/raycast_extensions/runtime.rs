use crate::error::AppError;
use crate::extension_tray::item::StatusBarItem;
use crate::extension_tray::manager::ExtensionTrayManager;
use crate::extensions::ExtensionRegistryState;
use crate::raycast_extensions::manifest::{RaycastExtensionMeta, RAYCAST_META_FILENAME};
use log::{debug, info, warn};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{ChildStdin, Command};
use tokio::sync::{oneshot, Mutex as AsyncMutex};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastRuntimeStatus {
    pub runtime_available: bool,
    pub runtime_kind: Option<String>,
    pub runtime_path: Option<String>,
    pub host_script_available: bool,
    pub host_script_path: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastLaunchRequest {
    #[serde(default)]
    pub session_id: Option<String>,
    pub extension_id: String,
    pub command_name: String,
    #[serde(default)]
    pub command_mode: Option<String>,
    #[serde(default)]
    pub arguments: Option<HashMap<String, Value>>,
    #[serde(default)]
    pub fallback_text: Option<String>,
    #[serde(default)]
    pub launch_type: Option<String>,
    #[serde(default)]
    pub appearance: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastLaunchResponse {
    pub session_id: String,
    pub mode: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct VNode {
    id: u64,
    #[serde(rename = "type")]
    node_type: String,
    #[serde(default)]
    props: serde_json::Map<String, Value>,
    #[serde(default)]
    children: Vec<VNode>,
}

struct SessionEntry {
    extension_id: String,
    command_name: String,
    done_tx: Option<oneshot::Sender<Result<(), String>>>,
}

type TrayCallbackMap = HashMap<(String, String), (String, HashMap<String, String>)>;

pub struct RaycastRuntimeState {
    stdin: AsyncMutex<Option<ChildStdin>>,
    sessions: Mutex<HashMap<String, SessionEntry>>,
    confirms: Mutex<HashMap<String, oneshot::Sender<bool>>>,
    pending_oauth: Mutex<Vec<(String, oneshot::Sender<String>)>>,
    tray_callbacks: Mutex<TrayCallbackMap>,
}

impl Default for RaycastRuntimeState {
    fn default() -> Self {
        Self::new()
    }
}

impl RaycastRuntimeState {
    pub fn new() -> Self {
        Self {
            stdin: AsyncMutex::new(None),
            sessions: Mutex::new(HashMap::new()),
            confirms: Mutex::new(HashMap::new()),
            pending_oauth: Mutex::new(Vec::new()),
            tray_callbacks: Mutex::new(HashMap::new()),
        }
    }

    pub fn register_confirm(&self, id: &str) -> Result<oneshot::Receiver<bool>, AppError> {
        let (tx, rx) = oneshot::channel();
        self.confirms
            .lock()
            .map_err(|_| AppError::Lock)?
            .insert(id.to_string(), tx);
        Ok(rx)
    }

    pub fn resolve_confirm(&self, id: &str, confirmed: bool) -> Result<(), AppError> {
        if let Some(tx) = self.confirms.lock().map_err(|_| AppError::Lock)?.remove(id) {
            let _ = tx.send(confirmed);
        }
        Ok(())
    }

    pub fn register_oauth(&self, state: &str) -> Result<oneshot::Receiver<String>, AppError> {
        if state.trim().is_empty() {
            return Err(AppError::Validation("OAuth state must not be empty".into()));
        }
        let (tx, rx) = oneshot::channel();
        let mut waiters = self.pending_oauth.lock().map_err(|_| AppError::Lock)?;
        waiters.retain(|(s, _)| s != state);
        waiters.push((state.to_string(), tx));
        Ok(rx)
    }

    pub fn cancel_oauth(&self, state: &str) {
        if let Ok(mut waiters) = self.pending_oauth.lock() {
            waiters.retain(|(s, _)| s != state);
        }
    }

    pub fn has_pending_oauth(&self) -> bool {
        self.pending_oauth
            .lock()
            .map(|waiters| !waiters.is_empty())
            .unwrap_or(false)
    }

    pub fn resolve_oauth_callback(&self, state: Option<&str>, code: &str) -> bool {
        let Ok(mut waiters) = self.pending_oauth.lock() else {
            return false;
        };
        let tx = match state.map(str::trim).filter(|s| !s.is_empty()) {
            Some(target) => {
                let Some(pos) = waiters.iter().position(|(s, _)| s == target) else {
                    return false;
                };
                waiters.remove(pos).1
            }
            None => {
                let Some((_, tx)) = waiters.pop() else {
                    return false;
                };
                tx
            }
        };
        tx.send(code.to_string()).is_ok()
    }

    pub fn status(&self, app: &AppHandle) -> RaycastRuntimeStatus {
        let rt = resolve_js_runtime(app);
        let host = resolve_host_script(app);
        RaycastRuntimeStatus {
            runtime_available: rt.is_some(),
            runtime_kind: rt.as_ref().map(|(k, _)| k.clone()),
            runtime_path: rt.map(|(_, p)| p.to_string_lossy().to_string()),
            host_script_available: host.is_some(),
            host_script_path: host.map(|p| p.to_string_lossy().to_string()),
        }
    }

    async fn ensure_process(self: &Arc<Self>, app: &AppHandle) -> Result<(), AppError> {
        let mut guard = self.stdin.lock().await;
        if guard.is_some() {
            return Ok(());
        }

        let (kind, runtime_bin) = resolve_js_runtime(app).ok_or_else(|| {
            AppError::NotFound(
                "No Node.js or Bun runtime found to execute Raycast extensions".into(),
            )
        })?;
        let host_js = resolve_host_script(app).ok_or_else(|| {
            AppError::NotFound(
                "Raycast runtime host.cjs not found (build meridian-raycast-runtime first)".into(),
            )
        })?;

        info!("[raycast-runtime] spawning {} host: {:?}", kind, host_js);

        let mut cmd = Command::new(&runtime_bin);
        cmd.arg(&host_js)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        if let Some(child_path) = augmented_child_path(&runtime_bin) {
            cmd.env("PATH", child_path);
        }
        // Ensure child Node process doesn't inherit VITEST env if run under tests
        cmd.env_remove("VITEST");
        cmd.env_remove("VITEST_WORKER_ID");

        let mut child = cmd
            .spawn()
            .map_err(|e| AppError::Platform(format!("Failed to spawn Raycast runtime: {e}")))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| AppError::Platform("Failed to capture runtime stdin".into()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| AppError::Platform("Failed to capture runtime stdout".into()))?;
        let stderr = child.stderr.take();

        *guard = Some(stdin);
        drop(guard);

        if let Some(err_stream) = stderr {
            tokio::spawn(async move {
                let mut reader = BufReader::new(err_stream).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    debug!("[raycast-host stderr] {line}");
                }
            });
        }

        let state_for_read = Arc::clone(self);
        let app_for_read = app.clone();
        tokio::spawn(async move {
            let mut reader = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if line.trim().is_empty() {
                    continue;
                }
                match serde_json::from_str::<Value>(&line) {
                    Ok(msg) => {
                        state_for_read.handle_worker_message(&app_for_read, msg);
                    }
                    Err(e) => {
                        warn!("[raycast-runtime] malformed worker JSON: {e}");
                    }
                }
            }
            let status = child.wait().await.ok();
            warn!("[raycast-runtime] host process exited ({status:?}); clearing stdin handle");
            let mut stdin_guard = state_for_read.stdin.lock().await;
            *stdin_guard = None;
            // Fail any awaiting no-view commands
            if let Ok(mut sessions) = state_for_read.sessions.lock() {
                for (_, mut entry) in sessions.drain() {
                    if let Some(tx) = entry.done_tx.take() {
                        let _ = tx.send(Err("Raycast runtime exited unexpectedly".into()));
                    }
                }
            }
        });

        Ok(())
    }

    async fn write_message(self: &Arc<Self>, app: &AppHandle, msg: &Value) -> Result<(), AppError> {
        self.ensure_process(app).await?;
        let line = format!("{}\n", serde_json::to_string(msg)?);
        let mut guard = self.stdin.lock().await;
        if let Some(stdin) = guard.as_mut() {
            if let Err(e) = stdin.write_all(line.as_bytes()).await {
                *guard = None;
                return Err(AppError::Platform(format!(
                    "Failed writing to Raycast runtime: {e}"
                )));
            }
            let _ = stdin.flush().await;
            Ok(())
        } else {
            Err(AppError::Platform("Raycast runtime stdin closed".into()))
        }
    }

    fn handle_worker_message(self: &Arc<Self>, app: &AppHandle, msg: Value) {
        let msg_type = msg.get("type").and_then(|v| v.as_str()).unwrap_or("");
        match msg_type {
            "ready" => {
                info!("[raycast-runtime] host process ready");
            }
            "render" => {
                crate::event_bridge::bridge_emit(app, "meridian:raycast:render", msg);
            }
            "commandDone" => {
                let sid = msg
                    .get("sessionId")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let err = msg
                    .get("error")
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string);
                if let Ok(mut map) = self.sessions.lock() {
                    if let Some(mut entry) = map.remove(&sid) {
                        if let Some(tx) = entry.done_tx.take() {
                            let _ = match &err {
                                Some(e) => tx.send(Err(e.clone())),
                                None => tx.send(Ok(())),
                            };
                        }
                    }
                }
                crate::event_bridge::bridge_emit(app, "meridian:raycast:done", msg);
            }
            "menuBarUpdate" => {
                let sid = msg
                    .get("sessionId")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let session_info = self.sessions.lock().ok().and_then(|s| {
                    s.get(&sid)
                        .map(|e| (e.extension_id.clone(), e.command_name.clone()))
                });
                if let Some((ext_id, cmd_name)) = session_info {
                    self.apply_menubar_update(app, &ext_id, &cmd_name, &sid, msg.get("tree"));
                }
            }
            "widgetUpdate" => {
                crate::event_bridge::bridge_emit(app, "meridian:raycast:widget-update", msg);
            }
            "rpcCall" => {
                let id = msg
                    .get("id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let sid = msg
                    .get("sessionId")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let method = msg
                    .get("method")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let params = msg.get("params").cloned().unwrap_or(Value::Null);
                let ext_id = self
                    .sessions
                    .lock()
                    .ok()
                    .and_then(|s| s.get(&sid).map(|e| e.extension_id.clone()))
                    .unwrap_or_default();

                let runtime = Arc::clone(self);
                let app_clone = app.clone();
                tokio::spawn(async move {
                    let reply = match crate::raycast_extensions::bridge::handle_rpc(
                        &app_clone, &runtime, &ext_id, &sid, &method, params,
                    )
                    .await
                    {
                        Ok(result) => json!({
                            "type": "rpcResponse",
                            "id": id,
                            "result": result,
                        }),
                        Err(e) => json!({
                            "type": "rpcResponse",
                            "id": id,
                            "error": e.to_string(),
                        }),
                    };
                    let _ = runtime.write_message(&app_clone, &reply).await;
                });
            }
            _ => {}
        }
    }

    fn apply_menubar_update(
        &self,
        app: &AppHandle,
        extension_id: &str,
        command_name: &str,
        session_id: &str,
        tree_val: Option<&Value>,
    ) {
        if !crate::extension_tray::is_extension_menu_bar_enabled(app, extension_id) {
            return;
        }
        let Some(tree_val) = tree_val else {
            return;
        };
        let Ok(nodes) = serde_json::from_value::<Vec<VNode>>(tree_val.clone()) else {
            return;
        };
        let Some(mb_node) = find_vnode(&nodes, "MenuBarExtra") else {
            return;
        };

        let (ext_path, ext_name, fallback_icon) = app
            .try_state::<ExtensionRegistryState>()
            .and_then(|registry| {
                registry.extensions.lock().ok().map(|reg| {
                    reg.get(extension_id).map(|rec| {
                        let cmd_icon = rec
                            .manifest
                            .commands
                            .iter()
                            .find(|c| c.id == command_name)
                            .and_then(|c| manifest_icon_str(c.icon.as_ref()))
                            .map(str::to_string);
                        let ext_icon =
                            manifest_icon_str(rec.manifest.icon.as_ref()).map(str::to_string);
                        (
                            PathBuf::from(&rec.path),
                            rec.manifest.name.clone(),
                            cmd_icon.or(ext_icon),
                        )
                    })
                })
            })
            .flatten()
            .unwrap_or_else(|| (PathBuf::new(), extension_id.to_string(), None));

        let resolved_icon_path = if ext_path.as_os_str().is_empty() {
            None
        } else {
            resolve_raycast_menubar_icon(
                extension_id,
                &ext_path,
                mb_node.props.get("icon"),
                fallback_icon.as_deref(),
            )
        };

        let mut cb_map = HashMap::new();
        let item = vnode_to_status_bar_item(
            extension_id,
            command_name,
            &ext_name,
            resolved_icon_path,
            mb_node,
            &mut cb_map,
        );

        if let Ok(mut tray_cbs) = self.tray_callbacks.lock() {
            tray_cbs.insert(
                (extension_id.to_string(), item.id.clone()),
                (session_id.to_string(), cb_map),
            );
        }

        if let Some(tray_mgr) = app.try_state::<ExtensionTrayManager>() {
            if let Err(e) = tray_mgr.register_or_update(&item) {
                warn!("[raycast-runtime] menu-bar tray update failed for {extension_id}: {e}");
            }
        }
    }

    pub async fn launch_command(
        self: &Arc<Self>,
        app: &AppHandle,
        req: RaycastLaunchRequest,
    ) -> Result<RaycastLaunchResponse, AppError> {
        let (ext_path, ext_name, manifest, meta, preferences) = {
            let registry = app.state::<ExtensionRegistryState>();
            let reg = registry.extensions.lock().map_err(|_| AppError::Lock)?;
            let record = reg.get(&req.extension_id).ok_or_else(|| {
                AppError::NotFound(format!("Extension '{}' not found", req.extension_id))
            })?;
            let meta_path = Path::new(&record.path).join(RAYCAST_META_FILENAME);
            let meta_raw = std::fs::read_to_string(&meta_path)?;
            let meta: RaycastExtensionMeta = serde_json::from_str(&meta_raw)?;
            let manifest = record.manifest.clone();
            let prefs =
                load_effective_preferences(app, &req.extension_id, &req.command_name, &manifest);
            (
                PathBuf::from(&record.path),
                manifest.name.clone(),
                manifest,
                meta,
                prefs,
            )
        };
        let _ = &manifest;

        let mode = req
            .command_mode
            .clone()
            .or_else(|| meta.command_modes.get(&req.command_name).cloned())
            .unwrap_or_else(|| "view".to_string());

        if mode == "menu-bar"
            && !crate::extension_tray::is_extension_menu_bar_enabled(app, &req.extension_id)
        {
            if req.launch_type.as_deref() == Some("background") {
                return Ok(RaycastLaunchResponse {
                    session_id: format!("rc_mb_{}_{}", req.extension_id, req.command_name),
                    mode,
                });
            }
            return Err(AppError::Validation(format!(
                "Menu bar items are disabled for '{}'. Enable \"Show in menu bar\" in Settings → Extensions.",
                ext_name
            )));
        }

        let direct_entry = ext_path.join(format!("{}.js", req.command_name));
        let entry_path = if direct_entry.is_file() {
            direct_entry
        } else if mode == "widget" {
            ext_path
                .join("widgets")
                .join(format!("{}.js", req.command_name))
        } else {
            direct_entry
        };
        if !entry_path.is_file() {
            return Err(AppError::NotFound(format!(
                "Raycast command bundle not found: {:?}",
                entry_path
            )));
        }

        let support_path = crate::raycast_extensions::raycast_support_dir(app, &req.extension_id)?;
        let assets_path = ext_path.join("assets");

        let session_id = if mode == "menu-bar" {
            format!("rc_mb_{}_{}", req.extension_id, req.command_name)
        } else {
            req.session_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToString::to_string)
                .unwrap_or_else(|| {
                    if mode == "widget" {
                        format!("rc_wdg_{}_{}", req.extension_id, req.command_name)
                    } else {
                        format!("rc_{}", uuid::Uuid::new_v4())
                    }
                })
        };

        let (done_tx, done_rx) = if mode == "no-view" {
            let (tx, rx) = oneshot::channel();
            (Some(tx), Some(rx))
        } else {
            (None, None)
        };

        {
            let mut map = self.sessions.lock().map_err(|_| AppError::Lock)?;
            map.insert(
                session_id.clone(),
                SessionEntry {
                    extension_id: req.extension_id.clone(),
                    command_name: req.command_name.clone(),
                    done_tx,
                },
            );
        }

        let launch_msg = json!({
            "type": "launch",
            "payload": {
                "sessionId": session_id,
                "extensionId": req.extension_id,
                "extensionName": meta.original_name,
                "ownerOrAuthorName": meta.owner_or_author,
                "commandName": req.command_name,
                "commandMode": mode,
                "entryPath": entry_path.to_string_lossy(),
                "assetsPath": assets_path.to_string_lossy(),
                "supportPath": support_path.to_string_lossy(),
                "isDevelopment": false,
                "appearance": req.appearance.unwrap_or_else(|| "dark".to_string()),
                "textSize": "medium",
                "launchType": req.launch_type.unwrap_or_else(|| "userInitiated".to_string()),
                "arguments": req.arguments.unwrap_or_default(),
                "fallbackText": req.fallback_text,
                "preferences": preferences,
                "preferenceKeyMap": meta.preference_key_map,
                "argumentKeyMap": meta.argument_key_map,
                "displayTitle": ext_name,
                "raycastDeeplinkEnabled": crate::raycast_extensions::deeplink::is_raycast_deeplink_enabled(app),
            }
        });

        self.write_message(app, &launch_msg).await?;

        if let Some(rx) = done_rx {
            match tokio::time::timeout(std::time::Duration::from_secs(30), rx).await {
                Ok(Ok(Ok(()))) => {}
                Ok(Ok(Err(err))) => return Err(AppError::Other(err)),
                Ok(Err(_)) => return Err(AppError::Other("Command session dropped".into())),
                Err(_) => {
                    return Err(AppError::Other(
                        "Raycast no-view command timed out after 30s".into(),
                    ))
                }
            }
        }

        Ok(RaycastLaunchResponse { session_id, mode })
    }

    pub async fn dispatch_event(
        self: &Arc<Self>,
        app: &AppHandle,
        session_id: &str,
        callback_id: &str,
        args: Vec<Value>,
    ) -> Result<(), AppError> {
        let msg = json!({
            "type": "event",
            "sessionId": session_id,
            "callbackId": callback_id,
            "args": args,
        });
        self.write_message(app, &msg).await
    }

    pub async fn pop_navigation(
        self: &Arc<Self>,
        app: &AppHandle,
        session_id: &str,
    ) -> Result<(), AppError> {
        let msg = json!({
            "type": "pop",
            "sessionId": session_id,
        });
        self.write_message(app, &msg).await
    }

    pub async fn stop_session(
        self: &Arc<Self>,
        app: &AppHandle,
        session_id: &str,
    ) -> Result<(), AppError> {
        if let Ok(mut map) = self.sessions.lock() {
            map.remove(session_id);
        }
        let msg = json!({
            "type": "stop",
            "sessionId": session_id,
        });
        if self.stdin.lock().await.is_some() {
            let _ = self.write_message(app, &msg).await;
        }
        Ok(())
    }

    pub async fn stop_sessions_for_extension(
        self: &Arc<Self>,
        app: &AppHandle,
        extension_id: &str,
    ) {
        let ids: Vec<String> = self
            .sessions
            .lock()
            .map(|m| {
                m.iter()
                    .filter(|(_, e)| e.extension_id == extension_id)
                    .map(|(k, _)| k.clone())
                    .collect()
            })
            .unwrap_or_default();
        for sid in ids {
            let _ = self.stop_session(app, &sid).await;
        }
        if let Ok(mut cbs) = self.tray_callbacks.lock() {
            cbs.retain(|(ext, _), _| ext != extension_id);
        }
    }

    pub async fn stop_menubar_sessions_for_extension(
        self: &Arc<Self>,
        app: &AppHandle,
        extension_id: &str,
    ) {
        let ids: Vec<String> = self
            .sessions
            .lock()
            .map(|m| {
                m.iter()
                    .filter(|(sid, e)| e.extension_id == extension_id && sid.starts_with("rc_mb_"))
                    .map(|(k, _)| k.clone())
                    .collect()
            })
            .unwrap_or_default();
        for sid in ids {
            let _ = self.stop_session(app, &sid).await;
        }
        if let Ok(mut cbs) = self.tray_callbacks.lock() {
            cbs.retain(|(ext, _), _| ext != extension_id);
        }
    }
}

/// Routes a native tray menu click for an imported `raycast.*` extension
/// back into the running Raycast menu-bar session's `onAction` callback.
pub fn handle_tray_click(app: &AppHandle, extension_id: &str, item_path: &[String]) {
    let Some(runtime) = app.try_state::<Arc<RaycastRuntimeState>>() else {
        return;
    };
    let leaf_id = item_path.last().map(String::as_str).unwrap_or("");
    let top_id = item_path.first().map(String::as_str).unwrap_or("");
    let target = runtime.tray_callbacks.lock().ok().and_then(|map| {
        if let Some((sid, cbs)) = map.get(&(extension_id.to_string(), top_id.to_string())) {
            if let Some(cb_id) = cbs.get(leaf_id) {
                return Some((sid.clone(), cb_id.clone()));
            }
        }
        map.iter()
            .filter(|((ext, _), _)| ext == extension_id)
            .find_map(|(_, (sid, cbs))| cbs.get(leaf_id).map(|cb_id| (sid.clone(), cb_id.clone())))
    });
    if let Some((sid, cb_id)) = target {
        let rt = Arc::clone(&runtime);
        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            let _ = rt.dispatch_event(&app_clone, &sid, &cb_id, vec![]).await;
        });
    }
}

fn find_vnode<'a>(nodes: &'a [VNode], target: &str) -> Option<&'a VNode> {
    for n in nodes {
        if n.node_type == target {
            return Some(n);
        }
        if let Some(found) = find_vnode(&n.children, target) {
            return Some(found);
        }
    }
    None
}

fn extract_callback_id(props: &serde_json::Map<String, Value>, key: &str) -> Option<String> {
    props
        .get(key)
        .and_then(|v| v.get("__cb"))
        .and_then(|v| v.as_str())
        .map(ToString::to_string)
}

fn sanitize_tray_title(raw: &str) -> String {
    raw.chars()
        .filter(|c| !c.is_control() && !matches!(c, '\u{2028}' | '\u{2029}'))
        .take(32)
        .collect()
}

fn convert_menubar_children(
    nodes: &[VNode],
    depth: usize,
    cb_map: &mut HashMap<String, String>,
) -> Vec<StatusBarItem> {
    if depth > 4 {
        return Vec::new();
    }
    let mut items = Vec::new();
    for (idx, n) in nodes.iter().enumerate() {
        match n.node_type.as_str() {
            "MenuBarExtra.Separator" => {
                items.push(StatusBarItem {
                    id: String::new(),
                    extension_id: None,
                    icon: None,
                    icon_path: None,
                    title: None,
                    text: String::new(),
                    checked: None,
                    submenu: None,
                    enabled: None,
                    separator: Some(true),
                });
            }
            "MenuBarExtra.Section" => {
                if let Some(title) = n
                    .props
                    .get("title")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                {
                    if !items.is_empty() {
                        items.push(StatusBarItem {
                            id: String::new(),
                            extension_id: None,
                            icon: None,
                            icon_path: None,
                            title: None,
                            text: String::new(),
                            checked: None,
                            submenu: None,
                            enabled: None,
                            separator: Some(true),
                        });
                    }
                    items.push(StatusBarItem {
                        id: format!("sec_{}_{}", n.id, idx),
                        extension_id: None,
                        icon: None,
                        icon_path: None,
                        title: None,
                        text: title.to_string(),
                        checked: None,
                        submenu: None,
                        enabled: Some(false),
                        separator: None,
                    });
                }
                items.extend(convert_menubar_children(&n.children, depth, cb_map));
            }
            "MenuBarExtra.Submenu" => {
                let id = format!("sub_{}_{}", n.id, idx);
                let title = n
                    .props
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Submenu")
                    .to_string();
                let children = convert_menubar_children(&n.children, depth + 1, cb_map);
                if !children.is_empty() {
                    items.push(StatusBarItem {
                        id,
                        extension_id: None,
                        icon: None,
                        icon_path: None,
                        title: None,
                        text: title,
                        checked: None,
                        submenu: Some(children),
                        enabled: None,
                        separator: None,
                    });
                }
            }
            "MenuBarExtra.Item" => {
                let id = format!("item_{}_{}", n.id, idx);
                let title = n
                    .props
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                if let Some(cb_id) = extract_callback_id(&n.props, "onAction") {
                    cb_map.insert(id.clone(), cb_id);
                }
                let has_action = cb_map.contains_key(&id);
                items.push(StatusBarItem {
                    id,
                    extension_id: None,
                    icon: None,
                    icon_path: None,
                    title: None,
                    text: title,
                    checked: None,
                    submenu: None,
                    enabled: if has_action { None } else { Some(false) },
                    separator: None,
                });
            }
            _ => {}
        }
    }
    items
}

fn manifest_icon_str(icon: Option<&crate::icons::ManifestIcon>) -> Option<&str> {
    match icon {
        Some(crate::icons::ManifestIcon::Short(s)) => Some(s.as_str()),
        Some(crate::icons::ManifestIcon::Image { dark, source, .. }) => {
            dark.as_deref().or(Some(source.as_str()))
        }
        _ => None,
    }
}

fn sanitize_tray_item_id(command_name: &str) -> String {
    let cleaned: String = command_name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "menubar".to_string()
    } else {
        cleaned
    }
}

fn is_supported_tray_raster(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| {
            matches!(
                ext.to_ascii_lowercase().as_str(),
                "png" | "jpg" | "jpeg" | "webp" | "ico" | "gif" | "bmp"
            )
        })
}

fn extract_vnode_icon_candidate(val: Option<&Value>) -> Option<String> {
    match val? {
        Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        }
        Value::Object(map) => match map.get("source")? {
            Value::String(s) => {
                let trimmed = s.trim();
                if trimmed.is_empty() {
                    None
                } else {
                    Some(trimmed.to_string())
                }
            }
            Value::Object(themes) => themes
                .get("dark")
                .or_else(|| themes.get("light"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string),
            _ => None,
        },
        _ => None,
    }
}

fn resolve_candidate_against_ext(extension_id: &str, ext_path: &Path, raw: &str) -> Option<String> {
    let candidate = raw.trim();
    if candidate.is_empty() {
        return None;
    }
    if candidate.starts_with("data:image/png;base64,") {
        return Some(candidate.to_string());
    }
    if candidate.starts_with("http://") || candidate.starts_with("https://") {
        return None;
    }

    let direct_path = Path::new(candidate);
    if direct_path.is_absolute() {
        if direct_path.is_file() && is_supported_tray_raster(direct_path) {
            return Some(direct_path.to_string_lossy().to_string());
        }
        return None;
    }

    let trimmed = candidate.trim_start_matches("./");
    let candidates = [format!("assets/{trimmed}"), trimmed.to_string()];
    for rel in candidates {
        let full = ext_path.join(&rel);
        if full.is_file() && is_supported_tray_raster(&full) {
            return Some(format!(
                "meridian-extension://{extension_id}/{}",
                rel.replace('\\', "/")
            ));
        }
    }
    None
}

fn resolve_raycast_menubar_icon(
    extension_id: &str,
    ext_path: &Path,
    mb_icon: Option<&Value>,
    manifest_icon: Option<&str>,
) -> Option<String> {
    if let Some(candidate) = extract_vnode_icon_candidate(mb_icon) {
        if let Some(resolved) = resolve_candidate_against_ext(extension_id, ext_path, &candidate) {
            return Some(resolved);
        }
    }
    if let Some(fallback) = manifest_icon {
        return resolve_candidate_against_ext(extension_id, ext_path, fallback);
    }
    None
}

fn vnode_to_status_bar_item(
    extension_id: &str,
    command_name: &str,
    ext_name: &str,
    icon_path: Option<String>,
    mb: &VNode,
    cb_map: &mut HashMap<String, String>,
) -> StatusBarItem {
    let title = mb
        .props
        .get("title")
        .and_then(|v| v.as_str())
        .map(sanitize_tray_title)
        .filter(|s| !s.is_empty());
    let tooltip = mb
        .props
        .get("tooltip")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(ext_name)
        .to_string();

    let children = convert_menubar_children(&mb.children, 2, cb_map);
    let fallback_icon = if icon_path.is_some() || title.is_some() {
        None
    } else {
        Some("icon:zap".to_string())
    };

    StatusBarItem {
        id: sanitize_tray_item_id(command_name),
        extension_id: Some(extension_id.to_string()),
        icon: fallback_icon,
        icon_path,
        title,
        text: tooltip,
        checked: None,
        submenu: if children.is_empty() {
            None
        } else {
            Some(children)
        },
        enabled: None,
        separator: None,
    }
}

fn load_effective_preferences(
    app: &AppHandle,
    extension_id: &str,
    command_name: &str,
    manifest: &crate::extensions::ExtensionManifest,
) -> HashMap<String, Value> {
    let mut result = HashMap::new();

    // 1. Seed extension-level and command-level defaults from manifest
    for pref in manifest.preferences.iter().flatten() {
        if let Some(def) = &pref.default {
            result.insert(pref.name.clone(), def.clone());
        }
    }
    if let Some(cmd) = manifest.commands.iter().find(|c| c.id == command_name) {
        for pref in cmd.preferences.iter().flatten() {
            if let Some(def) = &pref.default {
                result.insert(pref.name.clone(), def.clone());
            }
        }
    }

    // 2. Override with persisted user preferences from SQLite
    let Some(data_store) = app.try_state::<crate::storage::DataStore>() else {
        return result;
    };
    let Some(keystore) = app.try_state::<crate::crypto::keystore::KeystoreState>() else {
        return result;
    };
    let Ok(conn) = data_store.conn() else {
        return result;
    };
    let Ok(master_key) = keystore.master_key() else {
        return result;
    };
    if let Ok(rows) = crate::storage::extension_preferences::get_all_for_extension(
        &conn,
        extension_id,
        &master_key,
    ) {
        for row in rows {
            let applies = match row.command_id.as_deref() {
                None => true,
                Some(cid) => cid == command_name,
            };
            if applies {
                let parsed =
                    serde_json::from_str::<Value>(&row.value).unwrap_or(Value::String(row.value));
                result.insert(row.key, parsed);
            }
        }
    }
    result
}

pub fn resolve_js_runtime(app: &AppHandle) -> Option<(String, PathBuf)> {
    // 1. Check standard PATH and common Node.js version manager locations
    if let Ok(path_var) = std::env::var("PATH") {
        let exe_name = if cfg!(windows) { "node.exe" } else { "node" };
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(exe_name);
            if candidate.is_file() {
                return Some(("node".to_string(), candidate));
            }
        }
    }

    #[cfg(unix)]
    {
        for fixed in [
            "/opt/homebrew/bin/node",
            "/usr/local/bin/node",
            "/usr/bin/node",
        ] {
            let p = PathBuf::from(fixed);
            if p.is_file() {
                return Some(("node".to_string(), p));
            }
        }

        if let Some(home) = dirs::home_dir() {
            let nvm_dir = home.join(".nvm/versions/node");
            if let Ok(entries) = std::fs::read_dir(nvm_dir) {
                let mut versions: Vec<PathBuf> = entries
                    .flatten()
                    .map(|e| e.path().join("bin/node"))
                    .filter(|p| p.is_file())
                    .collect();
                versions.sort();
                if let Some(latest) = versions.pop() {
                    return Some(("node".to_string(), latest));
                }
            }

            let volta = home.join(".volta/bin/node");
            if volta.is_file() {
                return Some(("node".to_string(), volta));
            }

            // Raycast's own bundled Node.js runtime if present on macOS
            let raycast_node =
                home.join("Library/Application Support/com.raycast.macos/node/runtime");
            if let Ok(entries) = std::fs::read_dir(raycast_node) {
                for e in entries.flatten() {
                    let p = e.path().join("bin/node");
                    if p.is_file() {
                        return Some(("node".to_string(), p));
                    }
                }
            }
        }
    }

    // Fallback: Meridian's RuntimeManager (bun)
    if let Some(rm) = app.try_state::<crate::runtimes::RuntimeManager>() {
        if let Some(bun) = rm.resolve(app, "bun") {
            return Some(("bun".to_string(), bun));
        }
    }

    None
}

pub fn resolve_host_script(app: &AppHandle) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("raycast-runtime").join("host.cjs"));
        candidates.push(
            res_dir
                .join("resources")
                .join("raycast-runtime")
                .join("host.cjs"),
        );
    }
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    candidates.push(
        manifest_dir
            .join("resources")
            .join("raycast-runtime")
            .join("host.cjs"),
    );
    candidates.push(
        manifest_dir
            .join("..")
            .join("..")
            .join("meridian-raycast-runtime")
            .join("dist")
            .join("host.cjs"),
    );

    candidates
        .into_iter()
        .find(|p| p.is_file() && p.metadata().map(|m| m.len() > 0).unwrap_or(false))
}

/// Build an augmented `PATH` for the spawned Raycast Node/Bun host so GUI-launched
/// macOS builds (whose inherited `PATH` lacks Homebrew and user bin directories)
/// can still locate tools such as `op`, `brew`, `gh`, or `jq`.
fn augmented_child_path(runtime_bin: &Path) -> Option<std::ffi::OsString> {
    let mut entries: Vec<PathBuf> = Vec::new();
    let mut push_unique = |dir: PathBuf| {
        if dir.is_dir() && !entries.contains(&dir) {
            entries.push(dir);
        }
    };

    if let Some(parent) = runtime_bin.parent() {
        if !parent.as_os_str().is_empty() {
            push_unique(parent.to_path_buf());
        }
    }

    #[cfg(unix)]
    {
        for fixed in ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin"] {
            push_unique(PathBuf::from(fixed));
        }
        if let Some(home) = dirs::home_dir() {
            push_unique(home.join(".local/bin"));
        }
    }

    if let Some(existing) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&existing) {
            if !entries.contains(&dir) {
                entries.push(dir);
            }
        }
    }

    std::env::join_paths(entries).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn augmented_child_path_prepends_runtime_parent_directory() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let bin_dir = tmp.path().join("custom-node-bin");
        std::fs::create_dir_all(&bin_dir).unwrap();
        let fake_node = bin_dir.join("node");

        let joined = augmented_child_path(&fake_node).expect("joined PATH");
        let parts: Vec<PathBuf> = std::env::split_paths(&joined).collect();
        assert_eq!(parts.first(), Some(&bin_dir));
    }

    #[test]
    fn pending_oauth_resolves_with_and_without_state() {
        let state = RaycastRuntimeState::new();
        assert!(!state.has_pending_oauth());

        let mut rx = state.register_oauth("state-1").expect("register");
        assert!(state.has_pending_oauth());
        assert!(!state.resolve_oauth_callback(Some("wrong-state"), "code-bad"));
        assert!(state.resolve_oauth_callback(Some("state-1"), "code-abc"));
        assert!(!state.resolve_oauth_callback(Some("state-1"), "code-dup"));
        assert!(!state.has_pending_oauth());
        assert_eq!(rx.try_recv().unwrap(), "code-abc");

        let mut rx2 = state.register_oauth("state-2").expect("register2");
        let mut rx3 = state.register_oauth("state-3").expect("register3");
        // Stateless callback pops the most recently registered waiter.
        assert!(state.resolve_oauth_callback(None, "code-stateless"));
        assert_eq!(rx3.try_recv().unwrap(), "code-stateless");
        assert!(state.has_pending_oauth());

        state.cancel_oauth("state-2");
        assert!(!state.has_pending_oauth());
        assert!(!state.resolve_oauth_callback(None, "code-late"));
        assert!(rx2.try_recv().is_err());
    }

    #[test]
    fn resolves_raycast_menubar_icons_and_status_bar_item_fields() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let assets = tmp.path().join("assets");
        std::fs::create_dir_all(&assets).unwrap();
        std::fs::write(assets.join("todoist.png"), b"png").unwrap();
        std::fs::write(assets.join("custom-dark.png"), b"png").unwrap();

        // Direct asset filename
        let resolved_direct = resolve_raycast_menubar_icon(
            "raycast.doist.todoist",
            tmp.path(),
            Some(&Value::String("todoist.png".into())),
            Some("assets/todoist.png"),
        );
        assert_eq!(
            resolved_direct.as_deref(),
            Some("meridian-extension://raycast.doist.todoist/assets/todoist.png")
        );

        // Theme source object prefers dark
        let themed = serde_json::json!({
            "source": { "dark": "custom-dark.png", "light": "todoist.png" }
        });
        let resolved_themed = resolve_raycast_menubar_icon(
            "raycast.doist.todoist",
            tmp.path(),
            Some(&themed),
            Some("assets/todoist.png"),
        );
        assert_eq!(
            resolved_themed.as_deref(),
            Some("meridian-extension://raycast.doist.todoist/assets/custom-dark.png")
        );

        // Built-in Raycast enum / missing icon falls back to manifest.icon
        let fallback = resolve_raycast_menubar_icon(
            "raycast.doist.todoist",
            tmp.path(),
            Some(&Value::String("check-list-16".into())),
            Some("assets/todoist.png"),
        );
        assert_eq!(
            fallback.as_deref(),
            Some("meridian-extension://raycast.doist.todoist/assets/todoist.png")
        );

        let node = VNode {
            id: 1,
            node_type: "MenuBarExtra".into(),
            props: serde_json::Map::new(),
            children: vec![],
        };
        let mut cb_map = HashMap::new();
        let item = vnode_to_status_bar_item(
            "raycast.doist.todoist",
            "menu-bar",
            "Todoist",
            fallback,
            &node,
            &mut cb_map,
        );
        assert_eq!(item.id, "menu-bar");
        assert_eq!(
            item.icon_path.as_deref(),
            Some("meridian-extension://raycast.doist.todoist/assets/todoist.png")
        );
        assert_eq!(item.icon, None);
        assert_eq!(item.text, "Todoist");
    }
}
