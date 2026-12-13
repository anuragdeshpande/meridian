//! Non-destructive detection and migration from existing launcher installations
//! (Asyar and Raycast) during Meridian onboarding.
//!
//! Only inspects system application bundles and application support directories — never
//! user Desktop, Documents, or Downloads folders — so detection never triggers macOS TCC
//! permission prompts.

use crate::error::AppError;
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsyarDetection {
    pub detected: bool,
    pub app_installed: bool,
    pub data_dir: Option<String>,
    pub portals_count: usize,
    pub aliases_count: usize,
    pub extensions_count: usize,
    pub script_dirs_count: usize,
    pub has_settings: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastDetection {
    pub detected: bool,
    pub app_installed: bool,
    pub data_dir: Option<String>,
    pub extensions_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExistingLaunchersStatus {
    pub asyar: AsyarDetection,
    pub raycast: RaycastDetection,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsyarImportReport {
    pub portals_imported: usize,
    pub aliases_imported: usize,
    pub extensions_imported: usize,
    pub script_dirs_imported: usize,
    pub settings_imported: bool,
}

fn app_support_root() -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        dirs::data_dir()
    }
    #[cfg(not(target_os = "macos"))]
    {
        dirs::config_dir().or_else(dirs::data_dir)
    }
}

fn check_app_bundle_exists(bundle_names: &[&str]) -> bool {
    let mut roots = vec![PathBuf::from("/Applications")];
    if let Some(home) = dirs::home_dir() {
        roots.push(home.join("Applications"));
    }
    for root in roots {
        for name in bundle_names {
            if root.join(name).exists() {
                return true;
            }
        }
    }
    false
}

fn find_raycast_extensions_dir(data_dir: &Path) -> Option<PathBuf> {
    let direct = data_dir.join("extensions");
    if direct.is_dir() {
        return Some(direct);
    }
    if let Some(home) = dirs::home_dir() {
        let config_dir = home.join(".config").join("raycast").join("extensions");
        if config_dir.is_dir() {
            return Some(config_dir);
        }
    }
    None
}

fn count_visible_subdirs(dir: &Path) -> usize {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .filter(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            !name.starts_with('.') && entry.file_type().map(|t| t.is_dir()).unwrap_or(false)
        })
        .count()
}

fn extract_portals_array(value: &Value) -> Vec<Value> {
    for key in ["asyar:portals", "meridian:portals", "portals"] {
        if let Some(arr) = value.get(key).and_then(|v| v.as_array()) {
            return arr.clone();
        }
    }
    Vec::new()
}

fn read_asyar_portals(data_dir: &Path) -> Vec<Value> {
    let path = data_dir.join("portals.dat");
    let Ok(raw) = std::fs::read_to_string(path) else {
        return Vec::new();
    };
    let Ok(parsed) = serde_json::from_str::<Value>(&raw) else {
        return Vec::new();
    };
    extract_portals_array(&parsed)
}

fn read_asyar_settings(data_dir: &Path) -> Option<Value> {
    let path = data_dir.join("settings.dat");
    let raw = std::fs::read_to_string(path).ok()?;
    let parsed = serde_json::from_str::<Value>(&raw).ok()?;
    parsed.get("settings").cloned().or_else(|| {
        if parsed.is_object() {
            Some(parsed)
        } else {
            None
        }
    })
}

fn open_readonly_sqlite(db_path: &Path) -> Option<Connection> {
    if !db_path.is_file() {
        return None;
    }
    Connection::open_with_flags(
        db_path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .ok()
}

fn read_asyar_db_counts(data_dir: &Path) -> (usize, usize) {
    let Some(conn) = open_readonly_sqlite(&data_dir.join("asyar_data.db")) else {
        return (0, 0);
    };
    let aliases_count = conn
        .query_row("SELECT COUNT(*) FROM item_aliases", [], |r| {
            r.get::<_, i64>(0)
        })
        .unwrap_or(0)
        .max(0) as usize;
    let script_dirs_count = conn
        .query_row("SELECT COUNT(*) FROM script_directories", [], |r| {
            r.get::<_, i64>(0)
        })
        .unwrap_or(0)
        .max(0) as usize;
    (aliases_count, script_dirs_count)
}

pub fn detect_asyar_in(data_dir: Option<&Path>, app_installed: bool) -> AsyarDetection {
    let Some(dir) = data_dir.filter(|d| d.is_dir()) else {
        return AsyarDetection {
            detected: app_installed,
            app_installed,
            data_dir: None,
            portals_count: 0,
            aliases_count: 0,
            extensions_count: 0,
            script_dirs_count: 0,
            has_settings: false,
        };
    };

    let portals_count = read_asyar_portals(dir).len();
    let (aliases_count, script_dirs_count) = read_asyar_db_counts(dir);
    let extensions_count = count_visible_subdirs(&dir.join("extensions"));
    let has_settings = dir.join("settings.dat").is_file();

    AsyarDetection {
        detected: true,
        app_installed,
        data_dir: Some(dir.display().to_string()),
        portals_count,
        aliases_count,
        extensions_count,
        script_dirs_count,
        has_settings,
    }
}

pub fn detect_raycast_in(data_dir: Option<&Path>, app_installed: bool) -> RaycastDetection {
    let Some(dir) = data_dir.filter(|d| d.is_dir()) else {
        let fallback_exts = dirs::home_dir()
            .map(|h| h.join(".config").join("raycast").join("extensions"))
            .filter(|p| p.is_dir())
            .map(|p| count_visible_subdirs(&p))
            .unwrap_or(0);
        return RaycastDetection {
            detected: app_installed || fallback_exts > 0,
            app_installed,
            data_dir: None,
            extensions_count: fallback_exts,
        };
    };

    let extensions_count = find_raycast_extensions_dir(dir)
        .map(|ext_dir| count_visible_subdirs(&ext_dir))
        .unwrap_or(0);

    RaycastDetection {
        detected: true,
        app_installed,
        data_dir: Some(dir.display().to_string()),
        extensions_count,
    }
}

fn default_asyar_data_dir() -> Option<PathBuf> {
    app_support_root().map(|root| root.join("org.asyar"))
}

fn default_raycast_data_dir() -> Option<PathBuf> {
    app_support_root().map(|root| root.join("com.raycast.macos"))
}

/// Non-destructively detects installed/data-bearing Asyar and Raycast installations
/// without reading user document directories or prompting macOS TCC dialogs.
#[tauri::command(async)]
pub fn detect_existing_launchers() -> Result<ExistingLaunchersStatus, AppError> {
    let asyar_app = check_app_bundle_exists(&["asyar.app", "Asyar.app"]);
    let asyar_dir = default_asyar_data_dir();
    let asyar = detect_asyar_in(asyar_dir.as_deref(), asyar_app);

    let raycast_app = check_app_bundle_exists(&["Raycast.app"]);
    let raycast_dir = default_raycast_data_dir();
    let raycast = detect_raycast_in(raycast_dir.as_deref(), raycast_app);

    Ok(ExistingLaunchersStatus { asyar, raycast })
}

fn infer_portal_mode(entry: &Value) -> &'static str {
    if let Some(mode) = entry.get("mode").and_then(|v| v.as_str()) {
        if mode == "portal" || mode == "quicklink" {
            return if mode == "portal" {
                "portal"
            } else {
                "quicklink"
            };
        }
    }
    let url = entry.get("url").and_then(|v| v.as_str()).unwrap_or("");
    if url.contains("{query}") || url.contains("{argument") {
        "portal"
    } else {
        "quicklink"
    }
}

fn merge_portals_json(existing: Vec<Value>, incoming: Vec<Value>) -> (Vec<Value>, usize) {
    let mut seen: HashSet<(String, String)> = existing
        .iter()
        .filter_map(|v| {
            let name = v.get("name")?.as_str()?.trim().to_lowercase();
            let url = v.get("url")?.as_str()?.trim().to_string();
            Some((name, url))
        })
        .collect();

    let mut merged = existing;
    let mut imported = 0usize;

    for mut item in incoming {
        let Some(obj) = item.as_object_mut() else {
            continue;
        };
        let Some(name) = obj
            .get("name")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_lowercase())
        else {
            continue;
        };
        let Some(url) = obj
            .get("url")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
        else {
            continue;
        };
        if name.is_empty() || url.is_empty() || seen.contains(&(name.clone(), url.clone())) {
            continue;
        }
        seen.insert((name, url));
        if !obj.contains_key("mode") {
            let mode = infer_portal_mode(&Value::Object(obj.clone()));
            obj.insert("mode".to_string(), json!(mode));
        }
        merged.push(Value::Object(obj.clone()));
        imported += 1;
    }

    (merged, imported)
}

fn merge_safe_settings(target: &mut Value, source: &Value) -> bool {
    let Some(src_obj) = source.as_object() else {
        return false;
    };
    if !target.is_object() {
        *target = json!({});
    }
    let dst_obj = target.as_object_mut().expect("target must be object");
    let mut changed = false;

    // Appearance (theme, launchView)
    if let Some(src_app) = src_obj.get("appearance").and_then(|v| v.as_object()) {
        let dst_app = dst_obj
            .entry("appearance".to_string())
            .or_insert_with(|| json!({}));
        if !dst_app.is_object() {
            *dst_app = json!({});
        }
        let dst_app_obj = dst_app.as_object_mut().expect("appearance must be object");
        for key in ["theme", "launchView"] {
            if let Some(val) = src_app.get(key) {
                dst_app_obj.insert(key.to_string(), val.clone());
                changed = true;
            }
        }
    }

    // Global shortcut
    if let Some(shortcut) = src_obj.get("shortcut") {
        dst_obj.insert("shortcut".to_string(), shortcut.clone());
        changed = true;
    }

    // General (startAtLogin only — never auto-enable file indexing/onboarding skip)
    if let Some(src_gen) = src_obj.get("general").and_then(|v| v.as_object()) {
        if let Some(start_at_login) = src_gen.get("startAtLogin") {
            let dst_gen = dst_obj
                .entry("general".to_string())
                .or_insert_with(|| json!({}));
            if !dst_gen.is_object() {
                *dst_gen = json!({});
            }
            dst_gen
                .as_object_mut()
                .expect("general must be object")
                .insert("startAtLogin".to_string(), start_at_login.clone());
            changed = true;
        }
    }

    changed
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        let dst_path = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_recursive(&entry.path(), &dst_path)?;
        } else if ty.is_file() {
            std::fs::copy(entry.path(), dst_path)?;
        }
    }
    Ok(())
}

fn copy_extensions_non_conflicting(src_ext_dir: &Path, dst_ext_dir: &Path) -> usize {
    if !src_ext_dir.is_dir() {
        return 0;
    }
    if std::fs::create_dir_all(dst_ext_dir).is_err() {
        return 0;
    }
    let Ok(entries) = std::fs::read_dir(src_ext_dir) else {
        return 0;
    };
    let mut count = 0usize;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        if !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            continue;
        }
        let target = dst_ext_dir.join(&name);
        if target.exists() {
            continue;
        }
        if copy_dir_recursive(&entry.path(), &target).is_ok() {
            count += 1;
        }
    }
    count
}

#[derive(Debug, Clone)]
struct ImportedAliasRow {
    object_id: String,
    alias: String,
    item_name: String,
    item_type: String,
    created_at: i64,
}

fn read_asyar_db_records(data_dir: &Path) -> (Vec<ImportedAliasRow>, Vec<String>) {
    let Some(conn) = open_readonly_sqlite(&data_dir.join("asyar_data.db")) else {
        return (Vec::new(), Vec::new());
    };

    let mut aliases = Vec::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT object_id, alias, item_name, item_type, COALESCE(created_at, 0) FROM item_aliases ORDER BY created_at ASC",
    ) {
        if let Ok(rows) = stmt.query_map([], |row| {
            Ok(ImportedAliasRow {
                object_id: row.get(0)?,
                alias: row.get(1)?,
                item_name: row.get(2)?,
                item_type: row.get(3)?,
                created_at: row.get(4)?,
            })
        }) {
            for row in rows.flatten() {
                aliases.push(row);
            }
        }
    }

    let mut script_dirs = Vec::new();
    if let Ok(mut stmt) = conn.prepare("SELECT path FROM script_directories ORDER BY added_at ASC")
    {
        if let Ok(rows) = stmt.query_map([], |row| row.get::<_, String>(0)) {
            for row in rows.flatten() {
                script_dirs.push(row);
            }
        }
    }

    (aliases, script_dirs)
}

/// Non-destructively imports portals, safe settings, unencrypted aliases, script
/// directories, and installed extensions from `~/Library/Application Support/org.asyar`
/// into Meridian's active profile.
#[tauri::command(async)]
pub fn import_from_asyar(app: AppHandle) -> Result<AsyarImportReport, AppError> {
    let Some(source_dir) = default_asyar_data_dir().filter(|d| d.is_dir()) else {
        return Err(AppError::NotFound(
            "Asyar data directory was not found on this system.".to_string(),
        ));
    };

    let mut report = AsyarImportReport::default();

    // 1. Portals (non-destructive merge into portals.dat under "meridian:portals")
    let incoming_portals = read_asyar_portals(&source_dir);
    if !incoming_portals.is_empty() {
        use tauri_plugin_store::StoreExt;
        let store = app
            .store("portals.dat")
            .map_err(|e| AppError::Other(format!("portals store: {e}")))?;
        let existing = store
            .get("meridian:portals")
            .and_then(|v| v.as_array().cloned())
            .unwrap_or_default();
        let (merged, count) = merge_portals_json(existing, incoming_portals);
        if count > 0 {
            store.set("meridian:portals", Value::Array(merged));
            store
                .save()
                .map_err(|e| AppError::Other(format!("portals store save: {e}")))?;
            report.portals_imported = count;
        }
    }

    // 2. Safe settings (appearance, shortcut, startAtLogin — never copy onboarding/permissions)
    if let Some(src_settings) = read_asyar_settings(&source_dir) {
        use tauri_plugin_store::StoreExt;
        let store = app
            .store("settings.dat")
            .map_err(|e| AppError::Other(format!("settings store: {e}")))?;
        let mut current = store.get("settings").unwrap_or_else(|| json!({}));
        if merge_safe_settings(&mut current, &src_settings) {
            store.set("settings", current);
            store
                .save()
                .map_err(|e| AppError::Other(format!("settings store save: {e}")))?;
            report.settings_imported = true;
        }
    }

    // 3. Aliases & script directories from read-only asyar_data.db
    let (aliases, script_dirs) = read_asyar_db_records(&source_dir);
    if !aliases.is_empty() {
        if let Some(alias_state) = app.try_state::<crate::aliases::AliasState>() {
            for row in aliases {
                if alias_state
                    .set_alias(
                        &row.object_id,
                        &row.alias,
                        &row.item_name,
                        &row.item_type,
                        row.created_at,
                    )
                    .is_ok()
                {
                    report.aliases_imported += 1;
                }
            }
        }
    }
    if !script_dirs.is_empty() {
        if let Some(data_store) = app.try_state::<crate::storage::DataStore>() {
            if let Ok(conn) = data_store.conn() {
                for dir in script_dirs {
                    if Path::new(&dir).is_dir()
                        && crate::storage::script_directories::add(&conn, &dir).is_ok()
                    {
                        report.script_dirs_imported += 1;
                    }
                }
            }
        }
    }

    // 4. Extensions (copy non-conflicting extension folders)
    if let Ok(dst_ext_dir) = crate::extensions::get_extensions_dir(&app) {
        report.extensions_imported = copy_extensions_non_conflicting(
            &source_dir.join("extensions"),
            Path::new(&dst_ext_dir),
        );
    }

    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn detect_asyar_reads_portals_settings_extensions_without_touching_home_dirs() {
        let dir = TempDir::new().unwrap();
        std::fs::write(
            dir.path().join("portals.dat"),
            json!({
                "asyar:portals": [
                    { "id": "1", "name": "GitHub", "url": "https://github.com/search?q={query}" },
                    { "id": "2", "name": "Linear", "url": "https://linear.app" }
                ]
            })
            .to_string(),
        )
        .unwrap();
        std::fs::write(
            dir.path().join("settings.dat"),
            json!({ "settings": { "appearance": { "theme": "obsidian" } } }).to_string(),
        )
        .unwrap();
        std::fs::create_dir_all(dir.path().join("extensions").join("ext-a")).unwrap();
        std::fs::create_dir_all(dir.path().join("extensions").join(".staging-hidden")).unwrap();

        let detection = detect_asyar_in(Some(dir.path()), false);
        assert!(detection.detected);
        assert_eq!(detection.portals_count, 2);
        assert_eq!(detection.extensions_count, 1);
        assert!(detection.has_settings);
        assert_eq!(detection.aliases_count, 0);
        assert_eq!(detection.script_dirs_count, 0);
    }

    #[test]
    fn merge_portals_dedups_and_infers_mode() {
        let existing = vec![json!({
            "id": "p1",
            "name": "Google",
            "url": "https://www.google.com/search?q={query}",
            "mode": "portal"
        })];
        let incoming = vec![
            json!({ "id": "dup", "name": "Google", "url": "https://www.google.com/search?q={query}" }),
            json!({ "id": "p2", "name": "Figma", "url": "https://figma.com" }),
            json!({ "id": "p3", "name": "Rust Docs", "url": "https://doc.rust-lang.org/std/?search={query}" }),
        ];

        let (merged, count) = merge_portals_json(existing, incoming);
        assert_eq!(count, 2);
        assert_eq!(merged.len(), 3);
        assert_eq!(merged[1]["mode"], json!("quicklink"));
        assert_eq!(merged[2]["mode"], json!("portal"));
    }

    #[test]
    fn merge_safe_settings_ignores_onboarding_and_file_search() {
        let mut target = json!({
            "onboarding": { "completed": false },
            "fileSearch": { "enabled": false },
            "appearance": { "theme": "obsidian" }
        });
        let source = json!({
            "onboarding": { "completed": true },
            "fileSearch": { "enabled": true },
            "appearance": { "theme": "glacier", "launchView": "compact" },
            "shortcut": "Alt+Space",
            "general": { "startAtLogin": true }
        });

        let changed = merge_safe_settings(&mut target, &source);
        assert!(changed);
        assert_eq!(target["onboarding"]["completed"], json!(false));
        assert_eq!(target["fileSearch"]["enabled"], json!(false));
        assert_eq!(target["appearance"]["theme"], json!("glacier"));
        assert_eq!(target["appearance"]["launchView"], json!("compact"));
        assert_eq!(target["shortcut"], json!("Alt+Space"));
        assert_eq!(target["general"]["startAtLogin"], json!(true));
    }

    #[test]
    fn copy_extensions_skips_existing_and_hidden() {
        let src = TempDir::new().unwrap();
        let dst = TempDir::new().unwrap();

        std::fs::create_dir_all(src.path().join("ext-new")).unwrap();
        std::fs::write(src.path().join("ext-new").join("manifest.json"), "{}").unwrap();
        std::fs::create_dir_all(src.path().join("ext-existing")).unwrap();
        std::fs::create_dir_all(src.path().join(".staging-tmp")).unwrap();
        std::fs::create_dir_all(dst.path().join("ext-existing")).unwrap();

        let copied = copy_extensions_non_conflicting(src.path(), dst.path());
        assert_eq!(copied, 1);
        assert!(dst.path().join("ext-new").join("manifest.json").is_file());
        assert!(!dst.path().join(".staging-tmp").exists());
    }
}
