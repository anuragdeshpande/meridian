//! Extension tray subsystem.
//!
//! Each top-level `StatusBarItem` an extension registers becomes an
//! independent tray icon owned by the host. Meridian's own tray is untouched —
//! its setup stays in `crate::tray`.

pub mod backend;
pub mod commands;
pub mod extension_lookup;
pub mod icon;
pub mod item;
pub mod manager;
pub mod path;
pub mod validation;

pub use manager::ExtensionTrayManager;

/// Pure parser for the per-extension opt-in menu-bar flag
/// (`settings.extensions.menuBarEnabled[extensionId]`, disabled by default).
pub fn parse_extension_menu_bar_enabled(
    settings_root: Option<&serde_json::Value>,
    extension_id: &str,
) -> bool {
    settings_root
        .and_then(|s| s.get("extensions"))
        .and_then(|e| e.get("menuBarEnabled"))
        .and_then(|m| m.get(extension_id))
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
}

/// Returns `true` only if the user explicitly opted into showing menu-bar items
/// for `extension_id` in `settings.dat`. Disabled by default.
pub fn is_extension_menu_bar_enabled(app: &tauri::AppHandle, extension_id: &str) -> bool {
    use tauri_plugin_store::StoreExt;
    let Ok(store) = app.store("settings.dat") else {
        return false;
    };
    parse_extension_menu_bar_enabled(store.get("settings").as_ref(), extension_id)
}

#[cfg(test)]
mod opt_in_tests {
    use super::parse_extension_menu_bar_enabled;
    use serde_json::json;

    #[test]
    fn defaults_to_false_when_settings_missing() {
        assert!(!parse_extension_menu_bar_enabled(
            None,
            "raycast.doist.todoist"
        ));
    }

    #[test]
    fn defaults_to_false_when_menu_bar_map_missing() {
        let settings = json!({ "extensions": { "enabled": { "raycast.doist.todoist": true } } });
        assert!(!parse_extension_menu_bar_enabled(
            Some(&settings),
            "raycast.doist.todoist"
        ));
    }

    #[test]
    fn returns_false_when_explicitly_disabled() {
        let settings = json!({
            "extensions": {
                "menuBarEnabled": { "raycast.doist.todoist": false }
            }
        });
        assert!(!parse_extension_menu_bar_enabled(
            Some(&settings),
            "raycast.doist.todoist"
        ));
    }

    #[test]
    fn returns_true_only_when_explicitly_enabled() {
        let settings = json!({
            "extensions": {
                "menuBarEnabled": { "raycast.doist.todoist": true }
            }
        });
        assert!(parse_extension_menu_bar_enabled(
            Some(&settings),
            "raycast.doist.todoist"
        ));
        assert!(!parse_extension_menu_bar_enabled(
            Some(&settings),
            "raycast.raycast.github"
        ));
    }
}
