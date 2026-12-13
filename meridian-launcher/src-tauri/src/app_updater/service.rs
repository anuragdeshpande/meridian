use log::{error, info};
use serde::Deserialize;
use tauri::{AppHandle, Manager, Url};
use tauri_plugin_updater::UpdaterExt;

const CHANNEL_HEADER: &str = "X-Update-Channel";

/// GitHub `owner/repo` checked for launcher releases (`origin` fork by default).
pub const UPDATE_REPO: &str = match option_env!("MERIDIAN_UPDATE_REPO") {
    Some(repo) => repo,
    None => "anuragdeshpande/meridian",
};

/// Build the GitHub Releases `latest.json` endpoint URL for the `stable` channel.
pub fn stable_manifest_url(repo: &str) -> String {
    format!("https://github.com/{repo}/releases/latest/download/latest.json")
}

/// Build the GitHub REST API releases listing URL used by the `beta` channel.
pub fn github_releases_api_url(repo: &str) -> String {
    format!("https://api.github.com/repos/{repo}/releases?per_page=20")
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub(crate) struct GitHubReleaseAsset {
    pub name: String,
    pub browser_download_url: String,
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub(crate) struct GitHubRelease {
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub assets: Vec<GitHubReleaseAsset>,
}

/// Resolve the newest non-draft release `latest.json` asset URL (includes prereleases).
pub(crate) fn resolve_beta_manifest_url(releases: &[GitHubRelease]) -> Option<String> {
    releases.iter().filter(|rel| !rel.draft).find_map(|rel| {
        rel.assets
            .iter()
            .find(|asset| asset.name == "latest.json")
            .map(|asset| asset.browser_download_url.clone())
    })
}

async fn fetch_beta_manifest_url(repo: &str, app_version: &str) -> Result<Option<String>, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("http client init failed: {e}"))?;

    let resp = client
        .get(github_releases_api_url(repo))
        .header("User-Agent", format!("meridian/{app_version}"))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("failed to query GitHub releases: {e}"))?;

    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }

    if !resp.status().is_success() {
        return Err(format!(
            "GitHub releases API returned status {}",
            resp.status()
        ));
    }

    let releases: Vec<GitHubRelease> = resp
        .json()
        .await
        .map_err(|e| format!("failed to parse GitHub releases response: {e}"))?;

    Ok(resolve_beta_manifest_url(&releases))
}

/// Check for an available update, download it if found, and persist the sentinel.
/// Emits events to the frontend during the flow:
///   - `meridian:app-update:checking`   — before the network check
///   - `meridian:app-update:idle`       — when no update is available
///   - `meridian:app-update:downloading`— when an update is found and download begins
///   - `meridian:app-update:ready`      — when download+install is complete
///
/// Returns `Ok(Some(version))` when an update was downloaded, `Ok(None)` when
/// no update was found, or `Err(message)` on failure.
pub async fn check_and_maybe_download(
    app: &AppHandle,
    channel: &str,
) -> Result<Option<String>, String> {
    // Never self-update in dev builds: tauri-plugin-updater treats `target/debug/meridian`
    // as a `.app` bundle, clobbering `target/debug/` and breaking macOS TCC/Accessibility.
    if cfg!(debug_assertions) {
        info!("app_updater: skipping update check in dev build");
        crate::event_bridge::bridge_emit(app, "meridian:app-update:idle", ());
        return Ok(None);
    }

    // 1. Emit checking
    crate::event_bridge::bridge_emit(app, "meridian:app-update:checking", ());

    // 2. Resolve origin GitHub Releases manifest URL for the selected channel
    let app_version = app.package_info().version.to_string();
    let manifest_url_str = if channel == "beta" {
        match fetch_beta_manifest_url(UPDATE_REPO, &app_version).await? {
            Some(url) => url,
            None => {
                info!(
                    "app_updater: no beta release with latest.json found in {}",
                    UPDATE_REPO
                );
                crate::event_bridge::bridge_emit(app, "meridian:app-update:idle", ());
                return Ok(None);
            }
        }
    } else {
        stable_manifest_url(UPDATE_REPO)
    };
    let manifest_url = Url::parse(&manifest_url_str)
        .map_err(|e| format!("invalid update endpoint URL {manifest_url_str}: {e}"))?;

    // 3. Build updater targeting the resolved origin GitHub endpoint
    let today = crate::app_updater::daily_check::today_local_date();
    let check_flags = crate::app_updater::daily_check::flags_for_today(app, &today);
    let os_version = tauri_plugin_os::version().to_string();

    let channel_owned = channel.to_string();
    let mut builder = app
        .updater_builder()
        .endpoints(vec![manifest_url])
        .map_err(|e| e.to_string())?
        .header(CHANNEL_HEADER, channel)
        .map_err(|e| e.to_string())?
        .header(
            crate::app_updater::daily_check::OS_VERSION_HEADER,
            &os_version,
        )
        .map_err(|e| e.to_string())?;

    if check_flags.first_check_today {
        builder = builder
            .header(
                crate::app_updater::daily_check::FIRST_CHECK_TODAY_HEADER,
                "1",
            )
            .map_err(|e| e.to_string())?;
    }
    if check_flags.first_install_check {
        builder = builder
            .header(
                crate::app_updater::daily_check::FIRST_INSTALL_CHECK_HEADER,
                "1",
            )
            .map_err(|e| e.to_string())?;
    }

    let updater = builder
        .version_comparator(move |current, release| {
            // Standard semver: update if remote is newer
            if release.version > current {
                return true;
            }
            // If the user selected the stable channel, is currently running a pre-release (beta),
            // and the release is a stable version (no pre-release):
            // allow moving to stable even if the beta version number was higher (downgrade to stable).
            if channel_owned == "stable"
                && !current.pre.is_empty()
                && release.version.pre.is_empty()
            {
                return true;
            }
            false
        })
        .build()
        .map_err(|e| e.to_string())?;

    // 4. Check for an update
    let update = match updater.check().await {
        Ok(u) => u,
        Err(tauri_plugin_updater::Error::ReleaseNotFound) => {
            info!(
                "app_updater: no published release manifest found yet in {}",
                UPDATE_REPO
            );
            crate::event_bridge::bridge_emit(app, "meridian:app-update:idle", ());
            return Ok(None);
        }
        Err(e) => return Err(e.to_string()),
    };

    if check_flags.first_check_today {
        if let Err(e) = crate::app_updater::daily_check::mark_checked_today(app, &today) {
            error!("app_updater: failed to persist daily check date: {}", e);
        }
    }

    match update {
        None => {
            info!("app_updater: no update available");
            crate::event_bridge::bridge_emit(app, "meridian:app-update:idle", ());
            Ok(None)
        }
        Some(mut u) => {
            // `version` is the announced/new version; `current_version` is the running one.
            let version = u.version.clone();
            info!("app_updater: update found: {}", version);

            // Write to managed state so "Restart now" can read the pending version.
            if let Some(updater_state) = app.try_state::<crate::app_updater::AppUpdaterState>() {
                if let Ok(mut pending) = updater_state.pending.lock() {
                    *pending = Some(crate::app_updater::PendingUpdate {
                        version: version.clone(),
                    });
                }
            }

            // Emit downloading
            crate::event_bridge::bridge_emit(
                app,
                "meridian:app-update:downloading",
                serde_json::json!({ "version": version }),
            );

            // Write sentinel BEFORE downloading so that even if the download fails,
            // the next startup will re-check.
            crate::app_updater::sentinel::write_sentinel(app, &version).ok();

            // Strip one-shot daily-check flags before downloading the package (often from a CDN/GitHub host).
            u.headers
                .remove(crate::app_updater::daily_check::FIRST_CHECK_TODAY_HEADER);
            u.headers
                .remove(crate::app_updater::daily_check::FIRST_INSTALL_CHECK_HEADER);

            // Download and install (passive — relies on sentinel for apply-on-next-launch flow).
            let install_result = u.download_and_install(|_chunk, _total| {}, || {}).await;

            if let Err(e) = install_result {
                error!("app_updater: download_and_install failed: {}", e);
                // Don't return error — sentinel is written; next start will retry.
            }

            // Emit ready
            crate::event_bridge::bridge_emit(
                app,
                "meridian:app-update:ready",
                serde_json::json!({ "version": version }),
            );

            Ok(Some(version))
        }
    }
}

/// Called at cold start (before the main window shows). If a sentinel exists,
/// it means a previous run downloaded an update; re-check and apply it now.
pub async fn apply_on_start(app: &AppHandle) {
    // Never apply updates in dev builds; see `check_and_maybe_download`.
    if cfg!(debug_assertions) {
        return;
    }

    let sentinel = crate::app_updater::sentinel::read_sentinel(app);
    if sentinel.is_none() {
        return;
    }

    info!("app_updater: pending update sentinel found, applying on start...");

    // Delete sentinel first so a crash here doesn't loop forever.
    crate::app_updater::sentinel::delete_sentinel(app);

    // Read channel from settings, default to stable
    let channel = {
        use tauri_plugin_store::StoreExt;
        app.store("settings.dat")
            .ok()
            .and_then(|s| s.get("settings"))
            .and_then(|v| v.get("updates").cloned())
            .and_then(|u| u.get("channel").cloned())
            .and_then(|c| c.as_str().map(|s| s.to_owned()))
            .unwrap_or_else(|| "stable".to_string())
    };

    if let Err(e) = check_and_maybe_download(app, &channel).await {
        error!("app_updater: apply_on_start failed: {}", e);
    }

    // Clear pending state after apply attempt
    if let Some(updater_state) = app.try_state::<crate::app_updater::AppUpdaterState>() {
        if let Ok(mut pending) = updater_state.pending.lock() {
            *pending = None;
        }
    }
}

#[cfg(test)]
mod tests {
    // NOTE: `check_and_maybe_download` and `apply_on_start` both require a live
    // `AppHandle` with the updater plugin registered.  Constructing a fully wired
    // mock AppHandle in unit tests is not practical with Tauri 2's architecture
    // (the plugin graph and async runtime need to be real).
    //
    // What IS tested here:
    //   • The `CHANNEL_HEADER` constant has the expected value so callers can rely on it.
    //   • Sentinel interactions used inside the service are covered by `sentinel.rs` tests.
    //
    // Integration / smoke testing:
    //   • Run the app in dev mode, open the updater settings, and click "Check for updates".
    //   • Observe the `meridian:app-update:*` events in the browser DevTools console.

    use super::*;

    #[test]
    fn test_channel_header_constant() {
        assert_eq!(CHANNEL_HEADER, "X-Update-Channel");
    }

    #[test]
    fn test_origin_update_urls_default_to_origin_repo() {
        assert_eq!(UPDATE_REPO, "anuragdeshpande/meridian");
        assert_eq!(
            stable_manifest_url(UPDATE_REPO),
            "https://github.com/anuragdeshpande/meridian/releases/latest/download/latest.json"
        );
        assert_eq!(
            github_releases_api_url(UPDATE_REPO),
            "https://api.github.com/repos/anuragdeshpande/meridian/releases?per_page=20"
        );
    }

    #[test]
    fn test_resolve_beta_manifest_url_skips_drafts_and_missing_assets() {
        let empty: Vec<GitHubRelease> = Vec::new();
        assert_eq!(resolve_beta_manifest_url(&empty), None);

        let releases = vec![
            GitHubRelease {
                draft: true,
                assets: vec![GitHubReleaseAsset {
                    name: "latest.json".into(),
                    browser_download_url: "https://example.com/draft/latest.json".into(),
                }],
            },
            GitHubRelease {
                draft: false,
                assets: vec![GitHubReleaseAsset {
                    name: "meridian_0.1.3_arm64.dmg".into(),
                    browser_download_url: "https://example.com/no-manifest.dmg".into(),
                }],
            },
            GitHubRelease {
                draft: false,
                assets: vec![
                    GitHubReleaseAsset {
                        name: "meridian_0.1.2-6_arm64.dmg".into(),
                        browser_download_url: "https://example.com/beta.dmg".into(),
                    },
                    GitHubReleaseAsset {
                        name: "latest.json".into(),
                        browser_download_url:
                            "https://github.com/anuragdeshpande/meridian/releases/download/v0.1.2-6/latest.json"
                                .into(),
                    },
                ],
            },
        ];

        assert_eq!(
            resolve_beta_manifest_url(&releases).as_deref(),
            Some("https://github.com/anuragdeshpande/meridian/releases/download/v0.1.2-6/latest.json")
        );
    }
}
