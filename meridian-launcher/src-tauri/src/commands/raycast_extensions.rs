//! Thin Tauri command wrappers for Raycast extension scanning, import, and execution.

use crate::error::AppError;
use crate::extensions::scheduler::SchedulerState;
use crate::extensions::ExtensionRegistryState;
use crate::raycast_extensions::importer::{self, RaycastDetectedExtension, RaycastImportSummary};
use crate::raycast_extensions::manifest::read_raycast_widgets;
use crate::raycast_extensions::runtime::{
    RaycastLaunchRequest, RaycastLaunchResponse, RaycastRuntimeState, RaycastRuntimeStatus,
};
use serde::Serialize;
use serde_json::Value;
use std::path::Path;
use std::sync::Arc;
use tauri::{AppHandle, State};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastAvailableWidget {
    pub extension_id: String,
    pub extension_title: String,
    pub widget_name: String,
    pub title: String,
    pub description: String,
    pub icon: Option<String>,
    pub interval_secs: Option<u64>,
}

#[tauri::command]
pub async fn raycast_scan_installed_extensions(
    app_handle: AppHandle,
    custom_dir: Option<String>,
) -> Result<Vec<RaycastDetectedExtension>, AppError> {
    importer::scan_installed(&app_handle, custom_dir.as_deref())
}

#[tauri::command]
pub async fn raycast_import_extensions(
    app_handle: AppHandle,
    registry: State<'_, ExtensionRegistryState>,
    scheduler: State<'_, SchedulerState>,
    source_paths: Vec<String>,
) -> Result<RaycastImportSummary, AppError> {
    importer::import_extensions(&app_handle, &registry, &scheduler, source_paths)
}

#[tauri::command]
pub async fn raycast_import_all_installed_extensions(
    app_handle: AppHandle,
    registry: State<'_, ExtensionRegistryState>,
    scheduler: State<'_, SchedulerState>,
    custom_dir: Option<String>,
) -> Result<RaycastImportSummary, AppError> {
    importer::import_all_installed(&app_handle, &registry, &scheduler, custom_dir.as_deref())
}

#[tauri::command]
pub async fn raycast_runtime_status(
    app_handle: AppHandle,
    runtime: State<'_, Arc<RaycastRuntimeState>>,
) -> Result<RaycastRuntimeStatus, AppError> {
    Ok(runtime.status(&app_handle))
}

#[tauri::command]
pub async fn raycast_launch_command(
    app_handle: AppHandle,
    runtime: State<'_, Arc<RaycastRuntimeState>>,
    request: RaycastLaunchRequest,
) -> Result<RaycastLaunchResponse, AppError> {
    runtime.inner().launch_command(&app_handle, request).await
}

#[tauri::command]
pub async fn raycast_dispatch_event(
    app_handle: AppHandle,
    runtime: State<'_, Arc<RaycastRuntimeState>>,
    session_id: String,
    callback_id: String,
    args: Option<Vec<Value>>,
) -> Result<(), AppError> {
    runtime
        .inner()
        .dispatch_event(
            &app_handle,
            &session_id,
            &callback_id,
            args.unwrap_or_default(),
        )
        .await
}

#[tauri::command]
pub async fn raycast_pop_navigation(
    app_handle: AppHandle,
    runtime: State<'_, Arc<RaycastRuntimeState>>,
    session_id: String,
) -> Result<(), AppError> {
    runtime
        .inner()
        .pop_navigation(&app_handle, &session_id)
        .await
}

#[tauri::command]
pub async fn raycast_stop_session(
    app_handle: AppHandle,
    runtime: State<'_, Arc<RaycastRuntimeState>>,
    session_id: String,
) -> Result<(), AppError> {
    runtime.inner().stop_session(&app_handle, &session_id).await
}

#[tauri::command]
pub async fn raycast_confirm_reply(
    runtime: State<'_, Arc<RaycastRuntimeState>>,
    confirm_id: String,
    confirmed: bool,
) -> Result<(), AppError> {
    runtime.resolve_confirm(&confirm_id, confirmed)
}

#[tauri::command]
pub async fn raycast_deeplink_status(
    app_handle: AppHandle,
) -> Result<crate::raycast_extensions::deeplink::RaycastDeeplinkStatus, AppError> {
    crate::raycast_extensions::deeplink::get_status(&app_handle)
}

#[tauri::command]
pub async fn raycast_set_deeplink_enabled(
    app_handle: AppHandle,
    enabled: bool,
) -> Result<crate::raycast_extensions::deeplink::RaycastDeeplinkStatus, AppError> {
    crate::raycast_extensions::deeplink::set_deeplink_enabled(&app_handle, enabled)
}

#[tauri::command]
pub async fn raycast_list_widgets(
    registry: State<'_, ExtensionRegistryState>,
) -> Result<Vec<RaycastAvailableWidget>, AppError> {
    let reg = registry.extensions.lock().map_err(|_| AppError::Lock)?;
    let mut out = Vec::new();
    for (ext_id, record) in reg.iter() {
        if !ext_id.starts_with("raycast.") {
            continue;
        }
        let ext_dir = Path::new(&record.path);
        for w in read_raycast_widgets(ext_dir) {
            out.push(RaycastAvailableWidget {
                extension_id: ext_id.clone(),
                extension_title: record.manifest.name.clone(),
                widget_name: w.name,
                title: w.title,
                description: w.description,
                icon: w.icon,
                interval_secs: w.interval_secs,
            });
        }
    }
    out.sort_by(|a, b| {
        a.extension_title
            .cmp(&b.extension_title)
            .then_with(|| a.title.cmp(&b.title))
    });
    Ok(out)
}
