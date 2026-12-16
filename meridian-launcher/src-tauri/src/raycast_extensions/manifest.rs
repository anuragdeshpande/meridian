use crate::error::AppError;
use crate::extensions::dynamic_commands::validation::MAX_ARGUMENTS_PER_COMMAND;
use crate::extensions::{
    BackgroundSpec, CommandArgument, CommandArgumentType, DropdownOption, ExtensionCommand,
    ExtensionManifest, PreferenceDeclaration, PreferenceType,
};
use crate::icons::ManifestIcon;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;

pub const RAYCAST_META_FILENAME: &str = "raycast-meta.json";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastDropdownOption {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub value: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastPreferenceDecl {
    pub name: String,
    #[serde(rename = "type")]
    pub pref_type: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub required: Option<bool>,
    #[serde(default)]
    pub default: Option<serde_json::Value>,
    #[serde(default)]
    pub placeholder: Option<String>,
    #[serde(default)]
    pub data: Option<Vec<RaycastDropdownOption>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastArgumentDecl {
    pub name: String,
    #[serde(rename = "type")]
    pub arg_type: String,
    #[serde(default)]
    pub placeholder: Option<String>,
    #[serde(default)]
    pub required: Option<bool>,
    #[serde(default)]
    pub data: Option<Vec<RaycastDropdownOption>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastCommandDecl {
    pub name: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub subtitle: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub mode: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub interval: Option<String>,
    #[serde(default)]
    pub disabled_by_default: Option<bool>,
    #[serde(default)]
    pub preferences: Option<Vec<RaycastPreferenceDecl>>,
    #[serde(default)]
    pub arguments: Option<Vec<RaycastArgumentDecl>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastWidgetDecl {
    pub name: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub interval: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastWidgetMeta {
    pub name: String,
    pub title: String,
    pub description: String,
    pub icon: Option<String>,
    pub interval_secs: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastPackageJson {
    pub name: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub author: Option<String>,
    #[serde(default)]
    pub owner: Option<String>,
    #[serde(default)]
    pub version: Option<String>,
    #[serde(default)]
    pub platforms: Option<Vec<String>>,
    #[serde(default)]
    pub categories: Option<Vec<String>>,
    #[serde(default)]
    pub preferences: Option<Vec<RaycastPreferenceDecl>>,
    #[serde(default)]
    pub commands: Vec<RaycastCommandDecl>,
    #[serde(default)]
    pub widgets: Vec<RaycastWidgetDecl>,
}

/// Companion metadata persisted as `raycast-meta.json` inside an imported
/// Raycast extension directory so Meridian's native `manifest.json` remains pure
/// while the Raycast host retains full fidelity (original modes, intervals,
/// and unsanitized preference/argument key names).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RaycastExtensionMeta {
    pub raycast_uuid: Option<String>,
    pub source_dir: String,
    pub original_name: String,
    pub owner_or_author: String,
    #[serde(default)]
    pub command_modes: HashMap<String, String>,
    pub command_intervals: HashMap<String, u64>,
    pub preference_key_map: HashMap<String, String>,
    pub argument_key_map: HashMap<String, String>,
    #[serde(default)]
    pub widgets: Vec<RaycastWidgetMeta>,
}

/// Reads declared Raycast widgets from `raycast-meta.json` inside `ext_dir`.
pub fn read_raycast_widgets(ext_dir: &Path) -> Vec<RaycastWidgetMeta> {
    let meta_path = ext_dir.join(RAYCAST_META_FILENAME);
    let Ok(raw) = std::fs::read_to_string(meta_path) else {
        return Vec::new();
    };
    let Ok(meta) = serde_json::from_str::<RaycastExtensionMeta>(&raw) else {
        return Vec::new();
    };
    meta.widgets
}

/// Reads sorted command names declared as `mode: "menu-bar"` from `raycast-meta.json`
/// inside `ext_dir`. Returns an empty list if the metadata is absent or unreadable.
pub fn read_raycast_menu_bar_commands(ext_dir: &Path) -> Vec<String> {
    let meta_path = ext_dir.join(RAYCAST_META_FILENAME);
    let Ok(raw) = std::fs::read_to_string(meta_path) else {
        return Vec::new();
    };
    let Ok(meta) = serde_json::from_str::<RaycastExtensionMeta>(&raw) else {
        return Vec::new();
    };
    let mut cmds: Vec<String> = meta
        .command_modes
        .into_iter()
        .filter(|(_, mode)| mode == "menu-bar")
        .map(|(name, _)| name)
        .collect();
    cmds.sort();
    cmds
}

pub fn sanitize_id_segment(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            out.push(ch.to_ascii_lowercase());
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    let trimmed = out.trim_matches(|c| c == '-' || c == '.' || c == '_');
    if trimmed.is_empty() {
        "extension".to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn deterministic_extension_id(pkg: &RaycastPackageJson) -> String {
    let owner = pkg
        .owner
        .as_deref()
        .or(pkg.author.as_deref())
        .unwrap_or("local");
    format!(
        "raycast.{}.{}",
        sanitize_id_segment(owner),
        sanitize_id_segment(&pkg.name)
    )
}

fn sanitize_identifier(raw: &str, seen: &mut HashSet<String>) -> String {
    let mut base = String::with_capacity(raw.len());
    for (i, ch) in raw.chars().enumerate() {
        if ch.is_ascii_alphanumeric() || ch == '_' {
            if i == 0 && ch.is_ascii_digit() {
                base.push('_');
            }
            base.push(ch);
        } else {
            base.push('_');
        }
    }
    if base.is_empty() {
        base.push_str("field");
    }
    if seen.insert(base.clone()) {
        return base;
    }
    let mut idx = 2usize;
    loop {
        let candidate = format!("{base}_{idx}");
        if seen.insert(candidate.clone()) {
            return candidate;
        }
        idx += 1;
    }
}

fn resolve_icon_rel(ext_dir: &Path, raw: Option<&str>) -> Option<ManifestIcon> {
    let icon = raw.map(str::trim).filter(|s| !s.is_empty())?;
    let candidates = [format!("assets/{icon}"), icon.to_string()];
    for rel in candidates {
        if ext_dir.join(&rel).is_file() {
            return Some(ManifestIcon::Short(rel));
        }
    }
    None
}

pub fn parse_interval_seconds(raw: &str) -> Option<u64> {
    let s = raw.trim().to_ascii_lowercase();
    if s.is_empty() {
        return None;
    }
    let (num_part, mult) = if let Some(n) = s.strip_suffix('s') {
        (n, 1u64)
    } else if let Some(n) = s.strip_suffix('m') {
        (n, 60u64)
    } else if let Some(n) = s.strip_suffix('h') {
        (n, 3600u64)
    } else if let Some(n) = s.strip_suffix('d') {
        (n, 86400u64)
    } else {
        (s.as_str(), 1u64)
    };
    let val: u64 = num_part.trim().parse().ok()?;
    let secs = val.saturating_mul(mult).clamp(10, 86400);
    Some(secs)
}

fn translate_preferences(
    raw_prefs: &[RaycastPreferenceDecl],
    key_map: &mut HashMap<String, String>,
) -> Vec<PreferenceDeclaration> {
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(raw_prefs.len());

    for p in raw_prefs {
        let norm_name = sanitize_identifier(&p.name, &mut seen);
        key_map.insert(norm_name.clone(), p.name.clone());

        let title = p
            .title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .or_else(|| p.label.as_deref().map(str::trim).filter(|s| !s.is_empty()))
            .unwrap_or(&p.name)
            .to_string();

        let (pref_type, data, default) = match p.pref_type.as_str() {
            "password" => (
                PreferenceType::Password,
                None,
                p.default
                    .as_ref()
                    .and_then(|v| v.as_str().map(|s| serde_json::Value::String(s.to_string()))),
            ),
            "number" => (
                PreferenceType::Number,
                None,
                p.default.as_ref().and_then(|v| {
                    if v.is_number() {
                        Some(v.clone())
                    } else {
                        v.as_str()
                            .and_then(|s| s.parse::<f64>().ok())
                            .and_then(|n| {
                                serde_json::Number::from_f64(n).map(serde_json::Value::Number)
                            })
                    }
                }),
            ),
            "checkbox" => (
                PreferenceType::Checkbox,
                None,
                p.default.as_ref().and_then(|v| {
                    if v.is_boolean() {
                        Some(v.clone())
                    } else if let Some(s) = v.as_str() {
                        match s.trim().to_ascii_lowercase().as_str() {
                            "true" => Some(serde_json::Value::Bool(true)),
                            "false" => Some(serde_json::Value::Bool(false)),
                            _ => None,
                        }
                    } else {
                        None
                    }
                }),
            ),
            "dropdown" => {
                let options: Vec<DropdownOption> = p
                    .data
                    .as_deref()
                    .unwrap_or(&[])
                    .iter()
                    .filter(|o| !o.value.is_empty())
                    .map(|o| DropdownOption {
                        value: o.value.clone(),
                        title: if o.title.trim().is_empty() {
                            o.value.clone()
                        } else {
                            o.title.clone()
                        },
                    })
                    .collect();
                if options.is_empty() {
                    (
                        PreferenceType::Textfield,
                        None,
                        p.default.as_ref().and_then(|v| {
                            v.as_str().map(|s| serde_json::Value::String(s.to_string()))
                        }),
                    )
                } else {
                    let valid_default = p
                        .default
                        .as_ref()
                        .and_then(|v| v.as_str())
                        .filter(|d| options.iter().any(|o| o.value == *d))
                        .map(|d| serde_json::Value::String(d.to_string()));
                    (PreferenceType::Dropdown, Some(options), valid_default)
                }
            }
            "appPicker" => (PreferenceType::AppPicker, None, None),
            "file" => (
                PreferenceType::File,
                None,
                p.default
                    .as_ref()
                    .and_then(|v| v.as_str().map(|s| serde_json::Value::String(s.to_string()))),
            ),
            "directory" => (
                PreferenceType::Directory,
                None,
                p.default
                    .as_ref()
                    .and_then(|v| v.as_str().map(|s| serde_json::Value::String(s.to_string()))),
            ),
            _ => (
                PreferenceType::Textfield,
                None,
                p.default.as_ref().and_then(|v| match v {
                    serde_json::Value::String(s) => Some(serde_json::Value::String(s.clone())),
                    serde_json::Value::Number(n) => Some(serde_json::Value::String(n.to_string())),
                    _ => None,
                }),
            ),
        };

        out.push(PreferenceDeclaration {
            name: norm_name,
            preference_type: pref_type,
            title,
            description: p.description.clone().or_else(|| p.label.clone()),
            required: p.required,
            default,
            placeholder: p.placeholder.clone(),
            data,
        });
    }

    out
}

fn translate_arguments(
    raw_args: &[RaycastArgumentDecl],
    arg_key_map: &mut HashMap<String, String>,
) -> Vec<CommandArgument> {
    let mut seen = HashSet::new();
    let mut translated = Vec::with_capacity(raw_args.len());

    for a in raw_args {
        let norm_name = sanitize_identifier(&a.name, &mut seen);
        arg_key_map.insert(norm_name.clone(), a.name.clone());

        let (argument_type, data) = match a.arg_type.as_str() {
            "password" => (CommandArgumentType::Password, None),
            "dropdown" => {
                let options: Vec<DropdownOption> = a
                    .data
                    .as_deref()
                    .unwrap_or(&[])
                    .iter()
                    .filter(|o| !o.value.is_empty())
                    .map(|o| DropdownOption {
                        value: o.value.clone(),
                        title: if o.title.trim().is_empty() {
                            o.value.clone()
                        } else {
                            o.title.clone()
                        },
                    })
                    .collect();
                if options.is_empty() {
                    (CommandArgumentType::Text, None)
                } else {
                    (CommandArgumentType::Dropdown, Some(options))
                }
            }
            _ => (CommandArgumentType::Text, None),
        };

        translated.push(CommandArgument {
            name: norm_name,
            argument_type,
            placeholder: a.placeholder.clone(),
            required: a.required,
            default: None,
            data,
            seed: None,
        });
    }

    // Meridian enforces required arguments before optional ones and at most 3 arguments.
    let mut required_args = Vec::new();
    let mut optional_args = Vec::new();
    for arg in translated {
        if arg.required.unwrap_or(false) {
            required_args.push(arg);
        } else {
            optional_args.push(arg);
        }
    }
    required_args.extend(optional_args);
    required_args.truncate(MAX_ARGUMENTS_PER_COMMAND);
    required_args
}

fn map_platforms(raw: Option<&Vec<String>>) -> Option<Vec<String>> {
    let list = raw?;
    let mapped: Vec<String> = list
        .iter()
        .filter_map(|p| match p.trim().to_ascii_lowercase().as_str() {
            "macos" | "darwin" => Some("macos".to_string()),
            "windows" | "win32" => Some("windows".to_string()),
            "linux" => Some("linux".to_string()),
            _ => None,
        })
        .collect();
    if mapped.is_empty() {
        None
    } else {
        Some(mapped)
    }
}

/// Translates a Raycast `package.json` manifest into an Meridian `ExtensionManifest`
/// plus companion `RaycastExtensionMeta` (`raycast-meta.json`).
pub fn translate_raycast_package(
    pkg: &RaycastPackageJson,
    ext_dir: &Path,
    raycast_uuid: Option<&str>,
) -> Result<(ExtensionManifest, RaycastExtensionMeta), AppError> {
    if pkg.name.trim().is_empty() {
        return Err(AppError::Validation(
            "Raycast package.json is missing 'name'".into(),
        ));
    }

    let id = deterministic_extension_id(pkg);
    crate::extensions::installer::validate_extension_id(&id)?;

    let owner_or_author = pkg
        .owner
        .as_deref()
        .or(pkg.author.as_deref())
        .unwrap_or("local")
        .to_string();

    let mut preference_key_map = HashMap::new();
    let mut argument_key_map = HashMap::new();
    let mut command_modes = HashMap::new();
    let mut command_intervals = HashMap::new();

    let ext_prefs = pkg
        .preferences
        .as_deref()
        .map(|p| translate_preferences(p, &mut preference_key_map))
        .filter(|v| !v.is_empty());

    let mut commands = Vec::new();
    let mut has_background = false;

    for cmd in &pkg.commands {
        let mode_raw = cmd.mode.as_deref().unwrap_or("view");
        let entry_file = ext_dir.join(format!("{}.js", cmd.name));
        if !entry_file.is_file() {
            continue;
        }

        command_modes.insert(cmd.name.clone(), mode_raw.to_string());

        let (meridian_mode, component, schedule) = match mode_raw {
            "view" => ("view".to_string(), Some(cmd.name.clone()), None),
            "no-view" => {
                has_background = true;
                ("background".to_string(), None, None)
            }
            "menu-bar" => {
                has_background = true;
                let sched = cmd.interval.as_deref().and_then(parse_interval_seconds);
                if let Some(secs) = sched {
                    command_intervals.insert(cmd.name.clone(), secs);
                }
                ("background".to_string(), None, None)
            }
            _ => ("view".to_string(), Some(cmd.name.clone()), None),
        };

        let cmd_prefs = cmd
            .preferences
            .as_deref()
            .map(|p| translate_preferences(p, &mut preference_key_map))
            .filter(|v| !v.is_empty());

        let cmd_args = cmd
            .arguments
            .as_deref()
            .map(|a| translate_arguments(a, &mut argument_key_map))
            .filter(|v| !v.is_empty());

        let display_name = cmd
            .title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&cmd.name)
            .to_string();

        commands.push(ExtensionCommand {
            id: cmd.name.clone(),
            name: display_name,
            description: cmd.description.clone().unwrap_or_default(),
            trigger: None,
            mode: Some(meridian_mode),
            icon: resolve_icon_rel(ext_dir, cmd.icon.as_deref()),
            resolved_icon: None,
            component,
            schedule,
            searchable: if cmd.disabled_by_default.unwrap_or(false) {
                Some(false)
            } else {
                None
            },
            preferences: cmd_prefs,
            actions: None,
            arguments: cmd_args,
            require_any_of: None,
            footer_underlay: None,
            search_bar_accessory: None,
        });
    }

    let widgets: Vec<RaycastWidgetMeta> = pkg
        .widgets
        .iter()
        .filter(|w| {
            let trimmed = w.name.trim();
            if trimmed.is_empty() {
                return false;
            }
            ext_dir.join(format!("{trimmed}.js")).is_file()
                || ext_dir
                    .join("widgets")
                    .join(format!("{trimmed}.js"))
                    .is_file()
        })
        .map(|w| {
            let trimmed_name = w.name.trim().to_string();
            let title = w
                .title
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(&trimmed_name)
                .to_string();
            let icon = resolve_icon_rel(ext_dir, w.icon.as_deref())
                .and_then(|m| match m {
                    ManifestIcon::Short(s) => Some(s),
                    _ => None,
                })
                .or_else(|| {
                    w.icon
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(ToString::to_string)
                });
            RaycastWidgetMeta {
                name: trimmed_name,
                title,
                description: w.description.clone().unwrap_or_default(),
                icon,
                interval_secs: w.interval.as_deref().and_then(parse_interval_seconds),
            }
        })
        .collect();

    if commands.is_empty() && widgets.is_empty() {
        return Err(AppError::Validation(format!(
            "Raycast extension '{}' has no runnable commands or widgets with compiled .js entrypoints",
            pkg.name
        )));
    }

    let display_title = pkg
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&pkg.name)
        .to_string();

    let version = pkg
        .version
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("1.0.0")
        .to_string();

    let manifest = ExtensionManifest {
        id,
        name: display_title,
        version,
        description: pkg.description.clone().unwrap_or_default(),
        author: Some(owner_or_author.clone()),
        lifecycle: None,
        extension_type: Some("extension".to_string()),
        category: pkg
            .categories
            .as_ref()
            .and_then(|c| c.first())
            .map(|c| sanitize_id_segment(c)),
        background: if has_background {
            Some(BackgroundSpec {
                main: "raycast-host".to_string(),
            })
        } else {
            None
        },
        searchable: None,
        icon: resolve_icon_rel(ext_dir, pkg.icon.as_deref()),
        resolved_icon: None,
        commands,
        permissions: None,
        permission_args: None,
        min_app_version: None,
        meridian_sdk: None,
        platforms: map_platforms(pkg.platforms.as_ref()),
        preferences: ext_prefs,
        actions: None,
        onboarding: None,
        tools: None,
        runtimes: None,
        walkthrough: None,
        web_search_engines: None,
        web_readers: None,
        ai_providers: None,
        file_search_providers: None,
    };

    let meta = RaycastExtensionMeta {
        raycast_uuid: raycast_uuid.map(ToString::to_string),
        source_dir: ext_dir.to_string_lossy().to_string(),
        original_name: pkg.name.clone(),
        owner_or_author,
        command_modes,
        command_intervals,
        preference_key_map,
        argument_key_map,
        widgets,
    };

    Ok((manifest, meta))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::extensions::discovery::{validate_manifest, validate_preferences};

    #[test]
    fn translates_complex_raycast_package_and_passes_meridian_validators() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(tmp.path().join("assets")).unwrap();
        std::fs::write(tmp.path().join("assets/icon.png"), b"png").unwrap();
        std::fs::write(tmp.path().join("search.js"), b"").unwrap();
        std::fs::write(tmp.path().join("toggle.js"), b"").unwrap();
        std::fs::write(tmp.path().join("tray.js"), b"").unwrap();

        let pkg: RaycastPackageJson = serde_json::from_value(serde_json::json!({
            "name": "my-ext",
            "title": "My Raycast Ext",
            "description": "Test",
            "author": "JaneDoe",
            "icon": "icon.png",
            "preferences": [
                {
                    "name": "use-last-used",
                    "type": "checkbox",
                    "label": "Use last used",
                    "default": true
                },
                {
                    "name": "mode",
                    "type": "dropdown",
                    "title": "Mode",
                    "data": [{ "title": "Fast", "value": "fast" }],
                    "default": "stale-value"
                }
            ],
            "commands": [
                {
                    "name": "search",
                    "title": "Search",
                    "mode": "view",
                    "arguments": [
                        { "name": "opt1", "type": "text", "required": false },
                        { "name": "req1", "type": "text", "required": true },
                        { "name": "opt2", "type": "text", "required": false },
                        { "name": "opt3", "type": "text", "required": false }
                    ]
                },
                {
                    "name": "toggle",
                    "title": "Toggle",
                    "mode": "no-view"
                },
                {
                    "name": "tray",
                    "title": "Tray",
                    "mode": "menu-bar",
                    "interval": "5m"
                }
            ]
        }))
        .unwrap();

        let (manifest, meta) = translate_raycast_package(&pkg, tmp.path(), Some("uuid-1")).unwrap();
        assert_eq!(manifest.id, "raycast.janedoe.my-ext");
        assert!(validate_manifest(&manifest).is_ok());
        assert!(validate_preferences(manifest.preferences.as_ref().unwrap()).is_ok());
        assert_eq!(
            meta.preference_key_map
                .get("use_last_used")
                .map(String::as_str),
            Some("use-last-used")
        );
        assert_eq!(
            meta.command_modes.get("tray").map(String::as_str),
            Some("menu-bar")
        );
        assert_eq!(meta.command_intervals.get("tray"), Some(&300));
        // Required arg moved first, truncated to 3
        let search_args = manifest.commands[0].arguments.as_ref().unwrap();
        assert_eq!(search_args.len(), 3);
        assert_eq!(search_args[0].name, "req1");
        std::fs::write(
            tmp.path().join(RAYCAST_META_FILENAME),
            serde_json::to_string(&meta).unwrap(),
        )
        .unwrap();
        assert_eq!(read_raycast_menu_bar_commands(tmp.path()), vec!["tray"]);
    }

    #[test]
    fn parses_raycast_widgets_into_meta_with_fallback_subdir() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(tmp.path().join("widgets")).unwrap();
        std::fs::write(tmp.path().join("main.js"), b"").unwrap();
        std::fs::write(tmp.path().join("widgets/status-card.js"), b"").unwrap();

        let pkg: RaycastPackageJson = serde_json::from_value(serde_json::json!({
            "name": "widget-ext",
            "title": "Widget Ext",
            "commands": [{ "name": "main", "mode": "view" }],
            "widgets": [
                {
                    "name": "status-card",
                    "title": "Status Card",
                    "description": "Live health",
                    "interval": "15m"
                },
                {
                    "name": "missing-widget",
                    "title": "Should Ignore"
                }
            ]
        }))
        .unwrap();

        let (_manifest, meta) = translate_raycast_package(&pkg, tmp.path(), None).unwrap();
        assert_eq!(meta.widgets.len(), 1);
        assert_eq!(meta.widgets[0].name, "status-card");
        assert_eq!(meta.widgets[0].title, "Status Card");
        assert_eq!(meta.widgets[0].interval_secs, Some(900));

        std::fs::write(
            tmp.path().join(RAYCAST_META_FILENAME),
            serde_json::to_string(&meta).unwrap(),
        )
        .unwrap();
        let read_back = read_raycast_widgets(tmp.path());
        assert_eq!(read_back.len(), 1);
        assert_eq!(read_back[0].name, "status-card");
    }

    #[test]
    fn translates_all_locally_installed_raycast_extensions_without_error() {
        let Some(home) = dirs::home_dir() else {
            return;
        };
        let root = home.join(".config/raycast/extensions");
        if !root.is_dir() {
            return;
        }
        let mut count = 0usize;
        for entry in std::fs::read_dir(&root).unwrap().flatten() {
            let dir = entry.path();
            let pj = dir.join("package.json");
            if !dir.is_dir() || !pj.is_file() {
                continue;
            }
            let raw = std::fs::read_to_string(&pj).unwrap();
            let pkg: RaycastPackageJson = serde_json::from_str(&raw).unwrap_or_else(|e| {
                panic!("Failed parsing {:?}: {e}", pj);
            });
            let uuid = dir.file_name().and_then(|s| s.to_str());
            let (manifest, _meta) = match translate_raycast_package(&pkg, &dir, uuid) {
                Ok(parsed) => parsed,
                Err(AppError::Validation(msg))
                    if msg.contains(
                        "has no runnable commands or widgets with compiled .js entrypoints",
                    ) =>
                {
                    continue;
                }
                Err(e) => panic!("Failed translating {:?}: {e}", pj),
            };
            validate_manifest(&manifest)
                .unwrap_or_else(|e| panic!("Manifest invalid for {:?}: {e}", pj));
            if let Some(prefs) = &manifest.preferences {
                validate_preferences(prefs)
                    .unwrap_or_else(|e| panic!("Prefs invalid for {:?}: {e}", pj));
            }
            for cmd in &manifest.commands {
                if let Some(prefs) = &cmd.preferences {
                    validate_preferences(prefs)
                        .unwrap_or_else(|e| panic!("Cmd prefs invalid for {:?}: {e}", pj));
                }
            }
            count += 1;
        }
        assert!(
            count > 0,
            "Expected at least one installed Raycast extension"
        );
    }
}
