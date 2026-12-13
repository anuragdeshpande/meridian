use crate::error::AppError;
use crate::extensions::discovery::{validate_manifest, validate_preferences};
use crate::extensions::scheduler::{self, SchedulerState};
use crate::extensions::{get_app_data_dir, get_extensions_dir, ExtensionRegistryState};
use crate::raycast_extensions::manifest::{
    translate_raycast_package, RaycastExtensionMeta, RaycastPackageJson, RAYCAST_META_FILENAME,
};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastDetectedExtension {
    pub id: String,
    pub raycast_uuid: Option<String>,
    pub name: String,
    pub title: String,
    pub author: String,
    pub description: String,
    pub source_path: String,
    pub icon_path: Option<String>,
    pub command_count: usize,
    pub view_count: usize,
    pub no_view_count: usize,
    pub menu_bar_count: usize,
    pub already_imported: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastImportFailure {
    pub source_path: String,
    pub name: String,
    pub error: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastImportSummary {
    pub imported: Vec<String>,
    pub skipped: Vec<String>,
    pub failed: Vec<RaycastImportFailure>,
}

pub fn default_raycast_extensions_dir() -> Option<PathBuf> {
    let home = dirs::home_dir()?;
    let primary = home.join(".config").join("raycast").join("extensions");
    if primary.is_dir() {
        return Some(primary);
    }
    #[cfg(target_os = "macos")]
    {
        let alt = home
            .join("Library")
            .join("Application Support")
            .join("com.raycast.macos")
            .join("extensions");
        if alt.is_dir() {
            return Some(alt);
        }
    }
    Some(primary)
}

fn resolve_scan_dir(custom_dir: Option<&str>) -> Result<PathBuf, AppError> {
    if let Some(raw) = custom_dir.map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(PathBuf::from(raw));
    }
    default_raycast_extensions_dir()
        .ok_or_else(|| AppError::NotFound("Could not resolve home directory".into()))
}

fn resolve_detected_icon(ext_dir: &Path, icon_name: Option<&str>) -> Option<String> {
    let icon = icon_name.map(str::trim).filter(|s| !s.is_empty())?;
    let candidates = [ext_dir.join("assets").join(icon), ext_dir.join(icon)];
    candidates
        .into_iter()
        .find(|p| p.is_file())
        .map(|p| p.to_string_lossy().to_string())
}

pub fn scan_installed_in(
    scan_dir: &Path,
    extensions_dir: &Path,
) -> Result<Vec<RaycastDetectedExtension>, AppError> {
    if !scan_dir.is_dir() {
        return Ok(Vec::new());
    }

    let mut detected = Vec::new();

    for entry in fs::read_dir(scan_dir)?.flatten() {
        let dir = entry.path();
        if let Ok(meta) = fs::symlink_metadata(&dir) {
            if meta.file_type().is_symlink() || !meta.is_dir() {
                continue;
            }
        }
        let pkg_path = dir.join("package.json");
        if !pkg_path.is_file() {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&pkg_path) else {
            continue;
        };
        let Ok(pkg) = serde_json::from_str::<RaycastPackageJson>(&raw) else {
            continue;
        };

        let uuid = dir
            .file_name()
            .and_then(|s| s.to_str())
            .map(ToString::to_string);
        let Ok((manifest, meta)) = translate_raycast_package(&pkg, &dir, uuid.as_deref()) else {
            continue;
        };

        let mut view_count = 0usize;
        let mut no_view_count = 0usize;
        let mut menu_bar_count = 0usize;
        for mode in meta.command_modes.values() {
            match mode.as_str() {
                "no-view" => no_view_count += 1,
                "menu-bar" => menu_bar_count += 1,
                _ => view_count += 1,
            }
        }

        let already_imported = extensions_dir
            .join(&manifest.id)
            .join(RAYCAST_META_FILENAME)
            .is_file();

        detected.push(RaycastDetectedExtension {
            id: manifest.id,
            raycast_uuid: uuid,
            name: pkg.name.clone(),
            title: manifest.name,
            author: meta.owner_or_author,
            description: manifest.description,
            source_path: dir.to_string_lossy().to_string(),
            icon_path: resolve_detected_icon(&dir, pkg.icon.as_deref()),
            command_count: manifest.commands.len(),
            view_count,
            no_view_count,
            menu_bar_count,
            already_imported,
        });
    }

    detected.sort_by_key(|a| a.title.to_lowercase());
    Ok(detected)
}

pub fn scan_installed(
    app_handle: &AppHandle,
    custom_dir: Option<&str>,
) -> Result<Vec<RaycastDetectedExtension>, AppError> {
    let scan_dir = resolve_scan_dir(custom_dir)?;
    let extensions_dir = PathBuf::from(get_extensions_dir(app_handle)?);
    scan_installed_in(&scan_dir, &extensions_dir)
}

fn copy_raycast_dir(src: &Path, dst: &Path) -> Result<(), AppError> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)?.flatten() {
        let src_path = entry.path();
        let meta = fs::symlink_metadata(&src_path)?;
        // Never follow symlinks (skips ~/.config/raycast/extensions/node_modules links etc.)
        if meta.file_type().is_symlink() {
            continue;
        }
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        // Skip source maps and pre-existing Meridian generated files from source
        if name_str.ends_with(".js.map") || name_str == "manifest.json" {
            continue;
        }
        let dst_path = dst.join(&name);
        if meta.is_dir() {
            copy_raycast_dir(&src_path, &dst_path)?;
        } else if meta.is_file() {
            fs::copy(&src_path, &dst_path)?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let perms = meta.permissions();
                let _ = fs::set_permissions(&dst_path, fs::Permissions::from_mode(perms.mode()));
            }
        }
    }
    Ok(())
}

pub fn install_raycast_dir_into(
    extensions_dir: &Path,
    source_dir: &Path,
) -> Result<(String, RaycastExtensionMeta), AppError> {
    let pkg_path = source_dir.join("package.json");
    if !pkg_path.is_file() {
        return Err(AppError::Validation(format!(
            "No package.json found in {:?}",
            source_dir
        )));
    }

    let raw = fs::read_to_string(&pkg_path)?;
    let pkg: RaycastPackageJson = serde_json::from_str(&raw)?;
    let uuid = source_dir
        .file_name()
        .and_then(|s| s.to_str())
        .map(ToString::to_string);

    let (manifest, meta) = translate_raycast_package(&pkg, source_dir, uuid.as_deref())?;
    validate_manifest(&manifest)?;
    if let Some(prefs) = &manifest.preferences {
        validate_preferences(prefs).map_err(AppError::Validation)?;
    }
    for cmd in &manifest.commands {
        if let Some(prefs) = &cmd.preferences {
            validate_preferences(prefs).map_err(AppError::Validation)?;
        }
    }

    let target_dir = extensions_dir.join(&manifest.id);
    let staging_dir = extensions_dir.join(format!(".staging-{}", manifest.id));
    if staging_dir.exists() {
        let _ = fs::remove_dir_all(&staging_dir);
    }

    copy_raycast_dir(source_dir, &staging_dir)?;

    let manifest_json = serde_json::to_string_pretty(&manifest)?;
    fs::write(staging_dir.join("manifest.json"), manifest_json)?;

    let meta_json = serde_json::to_string_pretty(&meta)?;
    fs::write(staging_dir.join(RAYCAST_META_FILENAME), meta_json)?;

    if target_dir.exists() {
        fs::remove_dir_all(&target_dir)?;
    }
    fs::rename(&staging_dir, &target_dir)?;

    Ok((manifest.id, meta))
}

fn import_single_dir(
    app_handle: &AppHandle,
    extensions_dir: &Path,
    source_dir: &Path,
) -> Result<(String, RaycastExtensionMeta), AppError> {
    let (id, meta) = install_raycast_dir_into(extensions_dir, source_dir)?;

    // Ensure support directory exists
    let _ = crate::raycast_extensions::raycast_support_dir(app_handle, &id)?;
    let _ = get_app_data_dir(app_handle)?;

    Ok((id, meta))
}

pub fn import_extensions(
    app_handle: &AppHandle,
    registry: &ExtensionRegistryState,
    scheduler: &SchedulerState,
    source_paths: Vec<String>,
) -> Result<RaycastImportSummary, AppError> {
    let extensions_dir = PathBuf::from(get_extensions_dir(app_handle)?);
    let mut imported = Vec::new();
    let skipped = Vec::new();
    let mut failed = Vec::new();

    for raw_path in source_paths {
        let path = PathBuf::from(&raw_path);
        let fallback_name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("unknown")
            .to_string();

        match import_single_dir(app_handle, &extensions_dir, &path) {
            Ok((id, _meta)) => imported.push(id),
            Err(err) => failed.push(RaycastImportFailure {
                source_path: raw_path,
                name: fallback_name,
                error: err.to_string(),
            }),
        }
    }

    if !imported.is_empty() {
        crate::extensions::lifecycle::discover_all(app_handle, registry)?;
        scheduler::start_all_tasks(app_handle, registry, scheduler)?;
        crate::event_bridge::bridge_emit(app_handle, "extensions_updated", ());
    }

    Ok(RaycastImportSummary {
        imported,
        skipped,
        failed,
    })
}

pub fn import_all_installed(
    app_handle: &AppHandle,
    registry: &ExtensionRegistryState,
    scheduler: &SchedulerState,
    custom_dir: Option<&str>,
) -> Result<RaycastImportSummary, AppError> {
    let detected = scan_installed(app_handle, custom_dir)?;
    let paths: Vec<String> = detected.into_iter().map(|d| d.source_path).collect();
    import_extensions(app_handle, registry, scheduler, paths)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::extensions::discovery::scan_extensions_dir;
    use crate::extensions::ExtensionRuntimeKind;
    use serde_json::json;

    #[test]
    fn scan_install_and_discover_raycast_extension_round_trip() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let raycast_store = tmp.path().join("raycast_store");
        let meridian_extensions = tmp.path().join("meridian_extensions");
        fs::create_dir_all(&raycast_store).unwrap();
        fs::create_dir_all(&meridian_extensions).unwrap();

        let src_ext = raycast_store.join("uuid-1234");
        fs::create_dir_all(src_ext.join("assets")).unwrap();
        fs::create_dir_all(src_ext.join("bin")).unwrap();

        let pkg = json!({
            "name": "sample-tool",
            "title": "Sample Tool",
            "description": "Round-trip fixture",
            "icon": "icon.png",
            "author": "Alice",
            "commands": [
                { "name": "index", "title": "Open Tool", "mode": "view" },
                { "name": "silent", "title": "Run Silent", "mode": "no-view" }
            ]
        });
        fs::write(src_ext.join("package.json"), pkg.to_string()).unwrap();
        fs::write(src_ext.join("index.js"), "module.exports = () => null;").unwrap();
        fs::write(
            src_ext.join("silent.js"),
            "module.exports = async () => {};",
        )
        .unwrap();
        fs::write(src_ext.join("index.js.map"), "{}").unwrap();
        fs::write(src_ext.join("assets").join("icon.png"), b"PNG").unwrap();
        let helper_bin = src_ext.join("bin").join("helper.sh");
        fs::write(&helper_bin, "#!/bin/sh\necho ok\n").unwrap();

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&helper_bin, fs::Permissions::from_mode(0o755)).unwrap();
            std::os::unix::fs::symlink(
                raycast_store.join("nonexistent-node-modules"),
                src_ext.join("linked_modules"),
            )
            .unwrap();
        }

        // Before import: detected with already_imported = false
        let detected_before = scan_installed_in(&raycast_store, &meridian_extensions).unwrap();
        assert_eq!(detected_before.len(), 1);
        assert!(!detected_before[0].already_imported);
        assert_eq!(detected_before[0].command_count, 2);
        assert_eq!(detected_before[0].view_count, 1);
        assert_eq!(detected_before[0].no_view_count, 1);

        // Install into Meridian extensions directory
        let (id, _meta) = install_raycast_dir_into(&meridian_extensions, &src_ext).unwrap();
        let installed_dir = meridian_extensions.join(&id);
        assert!(installed_dir.join("manifest.json").is_file());
        assert!(installed_dir.join(RAYCAST_META_FILENAME).is_file());
        assert!(installed_dir.join("index.js").is_file());
        assert!(!installed_dir.join("index.js.map").exists());
        assert!(!installed_dir.join("linked_modules").exists());

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let copied_mode = fs::metadata(installed_dir.join("bin").join("helper.sh"))
                .unwrap()
                .permissions()
                .mode();
            assert_ne!(copied_mode & 0o111, 0, "executable bit should be preserved");
        }

        // After import: detected with already_imported = true
        let detected_after = scan_installed_in(&raycast_store, &meridian_extensions).unwrap();
        assert_eq!(detected_after.len(), 1);
        assert!(detected_after[0].already_imported);

        // Discovery classifies extension as Raycast runtime
        let discovered = scan_extensions_dir(&meridian_extensions, false);
        assert_eq!(discovered.len(), 1);
        assert_eq!(discovered[0].manifest.id, id);
        assert_eq!(discovered[0].runtime_kind, ExtensionRuntimeKind::Raycast);
    }
}
