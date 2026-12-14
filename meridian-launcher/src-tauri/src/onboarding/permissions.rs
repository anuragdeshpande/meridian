//! Non-prompting OS permission checks and explicit user-triggered grants for onboarding.

use crate::error::AppError;
use meridian_platform::{access_status, request_access, AccessKind, AccessState};
use serde::Serialize;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnboardingPermissionsStatus {
    pub is_macos: bool,
    pub accessibility: String,
    pub files_and_folders: String,
    pub calendar: String,
    pub reminders: String,
    pub screen_recording: String,
}

fn format_access_state(state: AccessState) -> String {
    match state {
        AccessState::Granted => "granted".to_string(),
        AccessState::Denied => "denied".to_string(),
        AccessState::NotDetermined => "notDetermined".to_string(),
        AccessState::WriteOnly => "writeOnly".to_string(),
        AccessState::Unsupported => "unsupported".to_string(),
    }
}

fn check_accessibility() -> String {
    #[cfg(target_os = "macos")]
    {
        if crate::platform::macos::is_accessibility_trusted() {
            "granted".to_string()
        } else {
            "notGranted".to_string()
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        "granted".to_string()
    }
}

fn check_screen_recording() -> String {
    #[cfg(target_os = "macos")]
    {
        if crate::platform::macos::is_screen_recording_trusted() {
            "granted".to_string()
        } else {
            "notGranted".to_string()
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        "granted".to_string()
    }
}

/// Non-prompting read of current OS permission states.
#[tauri::command(async)]
pub fn check_onboarding_permissions(
    app: AppHandle,
) -> Result<OnboardingPermissionsStatus, AppError> {
    let files_granted = crate::onboarding::persistence::read_files_granted(&app);
    let files_state = if cfg!(target_os = "macos") {
        if files_granted {
            "granted".to_string()
        } else {
            "notDetermined".to_string()
        }
    } else {
        "granted".to_string()
    };

    let calendar = access_status(AccessKind::Calendar)
        .map(format_access_state)
        .unwrap_or_else(|_| "unsupported".to_string());
    let reminders = access_status(AccessKind::Reminders)
        .map(format_access_state)
        .unwrap_or_else(|_| "unsupported".to_string());

    Ok(OnboardingPermissionsStatus {
        is_macos: cfg!(target_os = "macos"),
        accessibility: check_accessibility(),
        files_and_folders: files_state,
        calendar,
        reminders,
        screen_recording: check_screen_recording(),
    })
}

#[cfg(any(target_os = "macos", test))]
fn probe_user_folders_in(home: &std::path::Path) -> bool {
    let folders = ["Desktop", "Documents", "Downloads"];
    let mut granted_any = false;
    for folder in folders {
        let path = home.join(folder);
        if path.exists() && std::fs::read_dir(&path).is_ok() {
            granted_any = true;
        }
    }
    granted_any
}

#[cfg(target_os = "macos")]
fn probe_user_folders_for_tcc() -> bool {
    let Some(home) = dirs::home_dir() else {
        return false;
    };
    probe_user_folders_in(&home)
}

/// Explicitly requests a single permission in response to the user clicking "Grant".
#[tauri::command(async)]
pub async fn request_onboarding_permission(
    app: AppHandle,
    kind: String,
) -> Result<OnboardingPermissionsStatus, AppError> {
    match kind.as_str() {
        "accessibility" => {
            #[cfg(target_os = "macos")]
            crate::platform::macos::open_accessibility_prefs();
        }
        "filesAndFolders" => {
            let granted = {
                #[cfg(target_os = "macos")]
                {
                    tokio::task::spawn_blocking(probe_user_folders_for_tcc)
                        .await
                        .unwrap_or(false)
                }
                #[cfg(not(target_os = "macos"))]
                {
                    true
                }
            };
            let _ = crate::onboarding::persistence::write_files_granted(&app, granted);
            if let Some(file_index) =
                app.try_state::<std::sync::Arc<crate::file_index::service::FileIndexState>>()
            {
                let mut cfg = file_index.config();
                cfg.enabled = granted;
                let _ = crate::file_index::commands::file_index_set_config(
                    cfg,
                    app.clone(),
                    file_index,
                )
                .await;
            }
            if !granted {
                let mut status = check_onboarding_permissions(app)?;
                status.files_and_folders = "notGranted".to_string();
                return Ok(status);
            }
        }
        "calendar" => {
            let _ = tokio::task::spawn_blocking(|| request_access(AccessKind::Calendar)).await;
        }
        "reminders" => {
            let _ = tokio::task::spawn_blocking(|| request_access(AccessKind::Reminders)).await;
        }
        "screenRecording" => {
            #[cfg(target_os = "macos")]
            {
                crate::platform::macos::request_screen_recording_access();
            }
        }
        other => {
            return Err(AppError::Validation(format!(
                "Unknown onboarding permission kind: {other}"
            )));
        }
    }

    check_onboarding_permissions(app)
}

/// Opens macOS Keyboard Shortcuts settings so users switching to `⌘ Space`
/// can disable Spotlight's conflicting shortcut cleanly.
#[tauri::command]
pub fn open_spotlight_shortcuts_settings() {
    #[cfg(target_os = "macos")]
    {
        crate::platform::macos::open_spotlight_shortcuts_prefs();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn format_access_state_maps_all_variants() {
        assert_eq!(format_access_state(AccessState::Granted), "granted");
        assert_eq!(format_access_state(AccessState::Denied), "denied");
        assert_eq!(
            format_access_state(AccessState::NotDetermined),
            "notDetermined"
        );
        assert_eq!(format_access_state(AccessState::WriteOnly), "writeOnly");
        assert_eq!(format_access_state(AccessState::Unsupported), "unsupported");
    }

    #[test]
    fn probe_helper_detects_readable_user_folders_in_tempdir() {
        let home = tempfile::TempDir::new().unwrap();
        assert!(!probe_user_folders_in(home.path()));
        std::fs::create_dir(home.path().join("Documents")).unwrap();
        assert!(probe_user_folders_in(home.path()));
    }
}
