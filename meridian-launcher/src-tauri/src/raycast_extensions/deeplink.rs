use crate::deeplink::ExtensionDeeplinkPayload;
use crate::error::AppError;
use crate::extensions::{get_app_data_dir, get_extensions_dir};
use crate::raycast_extensions::manifest::{
    sanitize_id_segment, RaycastExtensionMeta, RAYCAST_META_FILENAME,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::AppHandle;
use url::Url;

pub const RAYCAST_BUNDLE_ID: &str = "com.raycast.macos";
pub const RAYCAST_SCHEMES: [&str; 2] = ["raycast", "com.raycast"];
const DEEPLINK_CONFIG_FILENAME: &str = "raycast-deeplink.json";

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct DeeplinkConfig {
    #[serde(default)]
    enabled: bool,
    #[serde(default)]
    previous_handlers: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RaycastDeeplinkStatus {
    pub enabled: bool,
    pub raycast_installed: bool,
    pub raycast_handler: Option<String>,
    pub com_raycast_handler: Option<String>,
    pub meridian_bundle_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RaycastOAuthCallback {
    pub state: Option<String>,
    pub code: String,
    pub provider: Option<String>,
    pub package_name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RaycastExtensionLink {
    pub author: String,
    pub extension: String,
    pub command: String,
    pub args: HashMap<String, String>,
}

fn config_path_in_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join(DEEPLINK_CONFIG_FILENAME)
}

fn read_config_in_dir(app_data_dir: &Path) -> DeeplinkConfig {
    let path = config_path_in_dir(app_data_dir);
    let Ok(raw) = fs::read_to_string(&path) else {
        return DeeplinkConfig::default();
    };
    serde_json::from_str::<DeeplinkConfig>(&raw).unwrap_or_default()
}

fn write_config_in_dir(app_data_dir: &Path, cfg: &DeeplinkConfig) -> Result<(), AppError> {
    if !app_data_dir.exists() {
        fs::create_dir_all(app_data_dir)?;
    }
    let path = config_path_in_dir(app_data_dir);
    let payload = serde_json::to_string_pretty(cfg)
        .map_err(|e| AppError::Other(format!("Failed to serialize deeplink config: {e}")))?;
    fs::write(path, payload)?;
    Ok(())
}

/// Returns `true` when experimental `raycast://` deep-link & OAuth interception is enabled.
pub fn is_raycast_deeplink_enabled(app: &AppHandle) -> bool {
    let Ok(dir) = get_app_data_dir(app) else {
        return false;
    };
    read_config_in_dir(&dir).enabled
}

#[cfg(target_os = "macos")]
fn choose_restore_handler(
    scheme: &str,
    meridian_bundle_id: &str,
    previous_handlers: &HashMap<String, String>,
) -> Option<String> {
    if let Some(prev) = previous_handlers.get(scheme) {
        if !prev.eq_ignore_ascii_case(meridian_bundle_id)
            && crate::platform::macos::is_bundle_installed(prev)
        {
            return Some(prev.clone());
        }
    }
    if crate::platform::macos::is_bundle_installed(RAYCAST_BUNDLE_ID) {
        return Some(RAYCAST_BUNDLE_ID.to_string());
    }
    None
}

#[cfg(target_os = "macos")]
fn apply_os_scheme_registration(meridian_bundle_id: &str, cfg: &mut DeeplinkConfig) {
    for scheme in RAYCAST_SCHEMES {
        let current = crate::platform::macos::get_default_url_scheme_handler(scheme);
        if cfg.enabled {
            if let Some(ref handler) = current {
                if !handler.eq_ignore_ascii_case(meridian_bundle_id) {
                    cfg.previous_handlers
                        .insert(scheme.to_string(), handler.clone());
                }
            }
            if let Err(status) =
                crate::platform::macos::set_default_url_scheme_handler(scheme, meridian_bundle_id)
            {
                log::warn!(
                    "[RaycastDeeplink] Failed to claim {scheme}:// for {meridian_bundle_id} (OSStatus={status})"
                );
            }
        } else if let Some(ref handler) = current {
            if handler.eq_ignore_ascii_case(meridian_bundle_id) {
                if let Some(target) =
                    choose_restore_handler(scheme, meridian_bundle_id, &cfg.previous_handlers)
                {
                    if let Err(status) =
                        crate::platform::macos::set_default_url_scheme_handler(scheme, &target)
                    {
                        log::warn!(
                            "[RaycastDeeplink] Failed to restore {scheme}:// to {target} (OSStatus={status})"
                        );
                    }
                }
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn apply_os_scheme_registration(_meridian_bundle_id: &str, _cfg: &mut DeeplinkConfig) {}

fn build_status(meridian_bundle_id: &str, enabled: bool) -> RaycastDeeplinkStatus {
    #[cfg(target_os = "macos")]
    {
        RaycastDeeplinkStatus {
            enabled,
            raycast_installed: crate::platform::macos::is_bundle_installed(RAYCAST_BUNDLE_ID),
            raycast_handler: crate::platform::macos::get_default_url_scheme_handler("raycast"),
            com_raycast_handler: crate::platform::macos::get_default_url_scheme_handler(
                "com.raycast",
            ),
            meridian_bundle_id: meridian_bundle_id.to_string(),
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        RaycastDeeplinkStatus {
            enabled,
            raycast_installed: false,
            raycast_handler: None,
            com_raycast_handler: None,
            meridian_bundle_id: meridian_bundle_id.to_string(),
        }
    }
}

/// Returns current deep-link setting and OS URL scheme ownership status.
pub fn get_status(app: &AppHandle) -> Result<RaycastDeeplinkStatus, AppError> {
    let dir = get_app_data_dir(app)?;
    let cfg = read_config_in_dir(&dir);
    Ok(build_status(app.config().identifier.as_str(), cfg.enabled))
}

/// Updates the `raycast://` deep-link toggle and synchronizes OS URL scheme registration.
pub fn set_deeplink_enabled(
    app: &AppHandle,
    enabled: bool,
) -> Result<RaycastDeeplinkStatus, AppError> {
    let dir = get_app_data_dir(app)?;
    let mut cfg = read_config_in_dir(&dir);
    cfg.enabled = enabled;
    let bundle_id = app.config().identifier.as_str();
    apply_os_scheme_registration(bundle_id, &mut cfg);
    write_config_in_dir(&dir, &cfg)?;
    Ok(build_status(bundle_id, cfg.enabled))
}

/// Synchronizes macOS URL scheme registration with the stored toggle on app startup.
pub fn sync_os_scheme_registration(app: &AppHandle) {
    let Ok(dir) = get_app_data_dir(app) else {
        return;
    };
    let mut cfg = read_config_in_dir(&dir);
    let before = cfg.clone();
    let bundle_id = app.config().identifier.as_str();
    apply_os_scheme_registration(bundle_id, &mut cfg);
    if cfg != before {
        let _ = write_config_in_dir(&dir, &cfg);
    }
}

/// Parses `raycast://oauth?...`, `raycast://oauth/callback?...`, `com.raycast:/oauth?...`, etc.
pub fn parse_raycast_oauth_callback(raw: &str) -> Option<RaycastOAuthCallback> {
    let parsed = Url::parse(raw).ok()?;
    let scheme = parsed.scheme().to_ascii_lowercase();
    if scheme != "raycast" && scheme != "com.raycast" {
        return None;
    }

    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    let path = parsed.path().to_ascii_lowercase();
    let is_oauth = host == "oauth"
        || host == "redirect"
        || path == "/oauth"
        || path == "/oauth/callback"
        || path.starts_with("/oauth/")
        || path == "/redirect"
        || path.starts_with("/redirect/");
    if !is_oauth {
        return None;
    }

    let mut code: Option<String> = None;
    let mut state: Option<String> = None;
    let mut provider: Option<String> = None;
    let mut package_name: Option<String> = None;

    for (k, v) in parsed.query_pairs() {
        let value = v.into_owned();
        if value.is_empty() {
            continue;
        }
        match k.as_ref() {
            "code" => code = Some(value),
            "state" => state = Some(value),
            "provider" => provider = Some(value),
            "package_name" | "packageName" => package_name = Some(value),
            _ => {}
        }
    }

    Some(RaycastOAuthCallback {
        state,
        code: code?,
        provider,
        package_name,
    })
}

/// Parses `raycast://extensions/<author>/<extension>/<command>?arguments=...` URLs.
pub fn parse_raycast_extension_deeplink(raw: &str) -> Option<RaycastExtensionLink> {
    let parsed = Url::parse(raw).ok()?;
    if !parsed.scheme().eq_ignore_ascii_case("raycast") {
        return None;
    }
    if parsed.host_str() != Some("extensions") {
        return None;
    }

    let segments: Vec<String> = parsed
        .path_segments()?
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    if segments.len() != 3 {
        return None;
    }

    let mut args = HashMap::new();
    for (k, v) in parsed.query_pairs() {
        match k.as_ref() {
            "arguments" => {
                if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(v.as_ref()) {
                    for (ak, av) in map {
                        let rendered = match av {
                            Value::String(s) => s,
                            Value::Null => continue,
                            other => other.to_string(),
                        };
                        args.insert(ak, rendered);
                    }
                }
            }
            "context" => {
                args.insert("launchContext".to_string(), v.into_owned());
            }
            key => {
                args.insert(key.to_string(), v.into_owned());
            }
        }
    }

    Some(RaycastExtensionLink {
        author: segments[0].clone(),
        extension: segments[1].clone(),
        command: segments[2].clone(),
        args,
    })
}

fn normalize_command_key(raw: &str) -> String {
    raw.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect()
}

fn match_command_id_in_manifest(manifest_path: &Path, raw_command: &str) -> Option<String> {
    let raw = fs::read_to_string(manifest_path).ok()?;
    let val: Value = serde_json::from_str(&raw).ok()?;
    let cmds = val.get("commands")?.as_array()?;
    let target_norm = normalize_command_key(raw_command);

    for cmd in cmds {
        if let Some(id) = cmd.get("id").and_then(Value::as_str) {
            if id == raw_command
                || id.eq_ignore_ascii_case(raw_command)
                || normalize_command_key(id) == target_norm
            {
                return Some(id.to_string());
            }
        }
    }
    None
}

fn matches_raycast_meta(ext_dir: &Path, author: &str, extension: &str) -> bool {
    let meta_path = ext_dir.join(RAYCAST_META_FILENAME);
    let Ok(raw) = fs::read_to_string(meta_path) else {
        return false;
    };
    let Ok(meta) = serde_json::from_str::<RaycastExtensionMeta>(&raw) else {
        return false;
    };
    meta.owner_or_author.eq_ignore_ascii_case(author)
        && meta.original_name.eq_ignore_ascii_case(extension)
}

/// Resolves a parsed Raycast extension deep link against installed extensions in `extensions_dir`.
pub fn resolve_raycast_extension_payload_in_dir(
    extensions_dir: &Path,
    link: &RaycastExtensionLink,
) -> Option<ExtensionDeeplinkPayload> {
    let expected_id = format!(
        "raycast.{}.{}",
        sanitize_id_segment(&link.author),
        sanitize_id_segment(&link.extension)
    );
    let direct_manifest = extensions_dir.join(&expected_id).join("manifest.json");
    if direct_manifest.is_file() {
        if let Some(command_id) = match_command_id_in_manifest(&direct_manifest, &link.command) {
            return Some(ExtensionDeeplinkPayload {
                extension_id: expected_id,
                command_id,
                args: link.args.clone(),
            });
        }
    }

    let entries = fs::read_dir(extensions_dir).ok()?;
    for entry in entries.flatten() {
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        let Some(ext_id) = dir.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if !ext_id.starts_with("raycast.") {
            continue;
        }
        if !matches_raycast_meta(&dir, &link.author, &link.extension) {
            continue;
        }
        let manifest_path = dir.join("manifest.json");
        if let Some(command_id) = match_command_id_in_manifest(&manifest_path, &link.command) {
            return Some(ExtensionDeeplinkPayload {
                extension_id: ext_id.to_string(),
                command_id,
                args: link.args.clone(),
            });
        }
    }

    None
}

/// Resolves a parsed Raycast extension deep link against the user's installed Meridian extensions.
pub fn resolve_raycast_extension_payload(
    app: &AppHandle,
    link: &RaycastExtensionLink,
) -> Option<ExtensionDeeplinkPayload> {
    let extensions_dir = get_extensions_dir(app).ok()?;
    resolve_raycast_extension_payload_in_dir(Path::new(&extensions_dir), link)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn config_defaults_disabled_and_roundtrips() {
        let tmp = tempdir().unwrap();
        let initial = read_config_in_dir(tmp.path());
        assert!(!initial.enabled);
        assert!(initial.previous_handlers.is_empty());

        let mut updated = initial;
        updated.enabled = true;
        updated
            .previous_handlers
            .insert("raycast".into(), RAYCAST_BUNDLE_ID.into());
        write_config_in_dir(tmp.path(), &updated).unwrap();

        let reloaded = read_config_in_dir(tmp.path());
        assert_eq!(reloaded, updated);
    }

    #[test]
    fn parses_raycast_and_com_raycast_oauth_callbacks() {
        let cb1 = parse_raycast_oauth_callback(
            "raycast://oauth?code=auth-123&state=st-456&package_name=github",
        )
        .unwrap();
        assert_eq!(cb1.code, "auth-123");
        assert_eq!(cb1.state.as_deref(), Some("st-456"));
        assert_eq!(cb1.package_name.as_deref(), Some("github"));

        let cb2 = parse_raycast_oauth_callback(
            "com.raycast:/oauth?code=auth-789&state=st-000&provider=linear",
        )
        .unwrap();
        assert_eq!(cb2.code, "auth-789");
        assert_eq!(cb2.state.as_deref(), Some("st-000"));
        assert_eq!(cb2.provider.as_deref(), Some("linear"));

        let cb3 =
            parse_raycast_oauth_callback("raycast://oauth/callback?code=c1&state=s1").unwrap();
        assert_eq!(cb3.code, "c1");
        assert_eq!(cb3.state.as_deref(), Some("s1"));

        let cb4 = parse_raycast_oauth_callback("raycast://redirect?code=c2&state=s2").unwrap();
        assert_eq!(cb4.code, "c2");
        assert_eq!(cb4.state.as_deref(), Some("s2"));

        // Stateless callbacks (omitted by Jira / GitHub OAuth proxies)
        let cb5 =
            parse_raycast_oauth_callback("raycast://oauth?code=jira-jwt&package_name=Extension")
                .unwrap();
        assert_eq!(cb5.code, "jira-jwt");
        assert_eq!(cb5.state, None);
        assert_eq!(cb5.package_name.as_deref(), Some("Extension"));

        let cb6 = parse_raycast_oauth_callback(
            "raycast://oauth?code=gh-code&package_name=Extension&iss=https%3A%2F%2Fgithub.com%2Flogin%2Foauth",
        )
        .unwrap();
        assert_eq!(cb6.code, "gh-code");
        assert_eq!(cb6.state, None);
        assert_eq!(cb6.package_name.as_deref(), Some("Extension"));

        assert!(parse_raycast_oauth_callback("meridian://oauth?code=c&state=s").is_none());
        assert!(parse_raycast_oauth_callback("raycast://oauth?state=s").is_none());
        assert!(parse_raycast_oauth_callback("raycast://extensions/a/b/c").is_none());
    }

    #[test]
    fn parses_raycast_extension_deeplinks() {
        let link = parse_raycast_extension_deeplink(
            "raycast://extensions/JaneDoe/my-ext/search-items?arguments=%7B%22query%22%3A%22hello%22%2C%22limit%22%3A10%7D",
        )
        .unwrap();
        assert_eq!(link.author, "JaneDoe");
        assert_eq!(link.extension, "my-ext");
        assert_eq!(link.command, "search-items");
        assert_eq!(link.args.get("query").map(String::as_str), Some("hello"));
        assert_eq!(link.args.get("limit").map(String::as_str), Some("10"));

        assert!(parse_raycast_extension_deeplink("raycast://oauth?code=a&state=b").is_none());
        assert!(parse_raycast_extension_deeplink("raycast://extensions/a/b").is_none());
        assert!(parse_raycast_extension_deeplink("meridian://extensions/a/b/c").is_none());
    }

    #[test]
    fn resolves_installed_raycast_extension_and_command_id() {
        let tmp = tempdir().unwrap();
        let ext_dir = tmp.path().join("raycast.janedoe.my-ext");
        fs::create_dir_all(&ext_dir).unwrap();
        fs::write(
            ext_dir.join("manifest.json"),
            r#"{"id":"raycast.janedoe.my-ext","commands":[{"id":"search_items","mode":"view"}]}"#,
        )
        .unwrap();

        let link =
            parse_raycast_extension_deeplink("raycast://extensions/JaneDoe/my-ext/search-items")
                .unwrap();
        let resolved = resolve_raycast_extension_payload_in_dir(tmp.path(), &link).unwrap();
        assert_eq!(resolved.extension_id, "raycast.janedoe.my-ext");
        assert_eq!(resolved.command_id, "search_items");
    }
}
