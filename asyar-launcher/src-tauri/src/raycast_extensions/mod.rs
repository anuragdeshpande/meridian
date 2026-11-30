pub mod bridge;
pub mod deeplink;
pub mod importer;
pub mod manifest;
pub mod runtime;

use crate::error::AppError;
use crate::extensions::get_app_data_dir;
use std::path::PathBuf;
use tauri::AppHandle;

/// Returns the isolated `supportPath` directory for an imported Raycast extension
/// under `$APPDATA/raycast-support/<extension_id>/`, creating it if absent.
pub fn raycast_support_dir(
    app_handle: &AppHandle,
    extension_id: &str,
) -> Result<PathBuf, AppError> {
    crate::extensions::installer::validate_extension_id(extension_id)?;
    let dir = get_app_data_dir(app_handle)?
        .join("raycast-support")
        .join(extension_id);
    if !dir.exists() {
        std::fs::create_dir_all(&dir)?;
    }
    Ok(dir)
}
