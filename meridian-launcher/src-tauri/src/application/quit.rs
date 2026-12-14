//! Cross-platform application quit and force-quit service.
//!
//! Used both by core launcher actions and by Tier 2 extensions granted the
//! `application:quit` permission. Pure validation, matching, and guardrail
//! logic stays un-gated so unit tests on any host exercise macOS, Windows,
//! and Linux rules.

use crate::error::AppError;
use crate::process_manager::protected::{classify, Os};
use crate::process_manager::types::RawProcess;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Clone, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AppQuitTarget {
    pub bundle_id: Option<String>,
    pub path: Option<String>,
    pub name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct QuitApplicationResult {
    pub terminated: bool,
    pub pids: Vec<u32>,
}

fn non_empty(value: Option<&str>) -> Option<&str> {
    value.map(str::trim).filter(|s| !s.is_empty())
}

fn normalize_path_str(path: &str) -> String {
    let trimmed = path.trim();
    let without_trailing = trimmed.trim_end_matches(['/', '\\']);
    if without_trailing.is_empty() {
        trimmed.to_string()
    } else {
        without_trailing.to_string()
    }
}

fn exe_stem_lower(path_or_name: &str) -> String {
    let base = path_or_name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(path_or_name)
        .trim();
    let lower = base.to_ascii_lowercase();
    lower.strip_suffix(".exe").unwrap_or(&lower).to_string()
}

/// Validates that at least one identifying field (`bundle_id`, `path`, or
/// `name`) is non-empty.
pub fn validate_target(target: &AppQuitTarget) -> Result<(), AppError> {
    if non_empty(target.bundle_id.as_deref()).is_none()
        && non_empty(target.path.as_deref()).is_none()
        && non_empty(target.name.as_deref()).is_none()
    {
        return Err(AppError::Validation(
            "At least one of bundleId, path, or name must be provided".into(),
        ));
    }
    Ok(())
}

/// Returns `true` when the candidate PID or bundle ID identifies Meridian itself.
pub fn is_self_target(
    current_pid: u32,
    candidate_pid: u32,
    self_bundle_id: Option<&str>,
    candidate_bundle_id: Option<&str>,
) -> bool {
    if candidate_pid == current_pid {
        return true;
    }
    match (non_empty(self_bundle_id), non_empty(candidate_bundle_id)) {
        (Some(self_id), Some(cand_id)) => self_id.eq_ignore_ascii_case(cand_id),
        _ => false,
    }
}

/// Checks whether a macOS running application is an OS-critical core process
/// using the same rules as `process_manager::protected`.
pub fn is_macos_protected_app(
    name: Option<&str>,
    bundle_id: Option<&str>,
    bundle_path: Option<&str>,
) -> bool {
    const CORE_BUNDLE_IDS: &[&str] = &[
        "com.apple.loginwindow",
        "com.apple.dock",
        "com.apple.WindowServer",
        "com.apple.finder",
    ];
    if let Some(bid) = non_empty(bundle_id) {
        if CORE_BUNDLE_IDS
            .iter()
            .any(|core| core.eq_ignore_ascii_case(bid))
        {
            return true;
        }
    }
    let raw = RawProcess {
        pid: 0,
        parent_pid: None,
        name: name.unwrap_or_default().to_string(),
        cpu_percent: 0.0,
        memory_bytes: 0,
        exe_path: bundle_path.unwrap_or_default().to_string(),
        owner: String::new(),
    };
    classify(Os::Macos, &raw)
}

fn process_matches_target(os: Os, target: &AppQuitTarget, p: &RawProcess) -> bool {
    if let Some(target_path) = non_empty(target.path.as_deref()) {
        let norm_target = normalize_path_str(target_path);
        let norm_exe = normalize_path_str(&p.exe_path);
        if !norm_exe.is_empty() {
            if os == Os::Linux {
                if norm_exe == norm_target {
                    return true;
                }
            } else if norm_exe.eq_ignore_ascii_case(&norm_target) {
                return true;
            }
            if os == Os::Macos && norm_target.ends_with(".app") {
                let prefix = format!("{norm_target}/");
                if norm_exe
                    .to_ascii_lowercase()
                    .starts_with(&prefix.to_ascii_lowercase())
                {
                    return true;
                }
            }
        }
        // On Windows/Linux, indexed application path may be a `.lnk` or `.desktop`
        // or binary path; compare against executable stem when explicit path is an `.exe`.
        if norm_target.to_ascii_lowercase().ends_with(".exe")
            && !p.exe_path.is_empty()
            && exe_stem_lower(&p.exe_path) == exe_stem_lower(&norm_target)
        {
            return true;
        }
    }

    if let Some(bundle_id) = non_empty(target.bundle_id.as_deref()) {
        let stem = exe_stem_lower(bundle_id);
        if !stem.is_empty()
            && (exe_stem_lower(&p.name) == stem
                || (!p.exe_path.is_empty() && exe_stem_lower(&p.exe_path) == stem))
        {
            return true;
        }
    }

    if let Some(name) = non_empty(target.name.as_deref()) {
        let target_stem = exe_stem_lower(name);
        if !target_stem.is_empty()
            && (exe_stem_lower(&p.name) == target_stem
                || (!p.exe_path.is_empty() && exe_stem_lower(&p.exe_path) == target_stem))
        {
            return true;
        }
    }

    false
}

/// Pure process-matching and guardrail evaluation for Windows/Linux snapshots.
pub fn match_process_candidates(
    os: Os,
    target: &AppQuitTarget,
    procs: &[RawProcess],
    current_pid: u32,
) -> Result<Vec<u32>, AppError> {
    validate_target(target)?;

    let mut matched_pids = Vec::new();
    let mut seen = HashSet::new();
    let mut saw_protected = false;

    for p in procs {
        if !process_matches_target(os, target, p) {
            continue;
        }
        if is_self_target(current_pid, p.pid, None, None) {
            return Err(AppError::Validation("Cannot quit Meridian itself".into()));
        }
        if classify(os, p) {
            saw_protected = true;
            continue;
        }
        if seen.insert(p.pid) {
            matched_pids.push(p.pid);
        }
    }

    if matched_pids.is_empty() {
        if saw_protected {
            return Err(AppError::Permission(
                "Cannot quit protected system application".into(),
            ));
        }
        return Err(AppError::NotFound(
            "Application is not currently running".into(),
        ));
    }

    Ok(matched_pids)
}

/// Quits (`force = false`) or force-quits (`force = true`) the target application.
pub fn quit_application(
    target: &AppQuitTarget,
    force: bool,
) -> Result<QuitApplicationResult, AppError> {
    validate_target(target)?;

    #[cfg(target_os = "macos")]
    {
        macos_impl::quit_application(target, force)
    }
    #[cfg(target_os = "windows")]
    {
        windows_impl::quit_application(target, force)
    }
    #[cfg(target_os = "linux")]
    {
        linux_impl::quit_application(target, force)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    {
        let _ = force;
        Err(AppError::Platform(
            "Quitting applications is not supported on this platform".into(),
        ))
    }
}

#[cfg(target_os = "macos")]
mod macos_impl {
    use super::*;
    use objc2::rc::Retained;
    use objc2_app_kit::{NSRunningApplication, NSWorkspace};
    use std::path::Path;

    fn ns_opt(s: Option<Retained<objc2_foundation::NSString>>) -> Option<String> {
        s.map(|v| v.to_string())
    }

    pub fn quit_application(
        target: &AppQuitTarget,
        force: bool,
    ) -> Result<QuitApplicationResult, AppError> {
        let current_pid = std::process::id();
        let current_bundle_id =
            unsafe { ns_opt(NSRunningApplication::currentApplication().bundleIdentifier()) };

        let resolved_bundle_id: Option<String> = non_empty(target.bundle_id.as_deref())
            .map(str::to_string)
            .or_else(|| {
                non_empty(target.path.as_deref()).and_then(|p| {
                    if p.to_ascii_lowercase().ends_with(".app") {
                        crate::application::service::extract_bundle_id(Path::new(p))
                    } else {
                        None
                    }
                })
            });
        let norm_target_path = non_empty(target.path.as_deref()).map(normalize_path_str);
        let fallback_name = if resolved_bundle_id.is_none() && norm_target_path.is_none() {
            non_empty(target.name.as_deref()).map(str::to_string)
        } else {
            None
        };

        let apps = unsafe { NSWorkspace::sharedWorkspace().runningApplications() };
        let mut matched: Vec<Retained<NSRunningApplication>> = Vec::new();
        let mut saw_protected = false;

        for i in 0..apps.count() {
            let app = unsafe { apps.objectAtIndex(i) };
            let pid = unsafe { app.processIdentifier() };
            if pid <= 0 {
                continue;
            }
            let pid_u32 = pid as u32;
            let app_bundle_id = unsafe { ns_opt(app.bundleIdentifier()) };
            let app_bundle_path = unsafe {
                app.bundleURL()
                    .and_then(|url| url.path())
                    .map(|p| normalize_path_str(&p.to_string()))
            };
            let app_name = unsafe { ns_opt(app.localizedName()) };

            let is_match = match (&resolved_bundle_id, &norm_target_path, &fallback_name) {
                (Some(bid), _, _)
                    if app_bundle_id
                        .as_deref()
                        .is_some_and(|abid| abid.eq_ignore_ascii_case(bid)) =>
                {
                    true
                }
                (_, Some(path), _)
                    if app_bundle_path
                        .as_deref()
                        .is_some_and(|ap| ap.eq_ignore_ascii_case(path)) =>
                {
                    true
                }
                (_, _, Some(name))
                    if app_name
                        .as_deref()
                        .is_some_and(|an| an.eq_ignore_ascii_case(name)) =>
                {
                    true
                }
                _ => false,
            };

            if !is_match {
                continue;
            }

            if is_self_target(
                current_pid,
                pid_u32,
                current_bundle_id.as_deref(),
                app_bundle_id.as_deref(),
            ) {
                return Err(AppError::Validation("Cannot quit Meridian itself".into()));
            }

            if is_macos_protected_app(
                app_name.as_deref(),
                app_bundle_id.as_deref(),
                app_bundle_path.as_deref(),
            ) {
                saw_protected = true;
                continue;
            }

            matched.push(app);
        }

        if matched.is_empty() {
            if saw_protected {
                return Err(AppError::Permission(
                    "Cannot quit protected system application".into(),
                ));
            }
            return Err(AppError::NotFound(
                "Application is not currently running".into(),
            ));
        }

        let mut pids = Vec::new();
        for app in matched {
            let pid = unsafe { app.processIdentifier() } as u32;
            let ok = unsafe {
                if force {
                    app.forceTerminate()
                } else {
                    app.terminate()
                }
            };
            if ok {
                pids.push(pid);
            }
        }

        if pids.is_empty() {
            return Err(AppError::Platform(
                "Failed to terminate running application".into(),
            ));
        }

        Ok(QuitApplicationResult {
            terminated: true,
            pids,
        })
    }
}

#[cfg(target_os = "windows")]
mod windows_impl {
    use super::*;
    use std::collections::HashSet;
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, RefreshKind, Signal, System};
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowThreadProcessId, PostMessageW, WM_CLOSE,
    };

    struct CloseWindowState {
        target_pids: HashSet<u32>,
        closed_pids: HashSet<u32>,
    }

    unsafe extern "system" fn enum_close_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let state = unsafe { &mut *(lparam.0 as *mut CloseWindowState) };
        let mut pid: u32 = 0;
        unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
        if state.target_pids.contains(&pid) {
            if unsafe { PostMessageW(Some(hwnd), WM_CLOSE, WPARAM(0), LPARAM(0)) }.is_ok() {
                state.closed_pids.insert(pid);
            }
        }
        BOOL(1)
    }

    pub fn quit_application(
        target: &AppQuitTarget,
        force: bool,
    ) -> Result<QuitApplicationResult, AppError> {
        let mut resolved_target = target.clone();
        if let Some(path) = non_empty(target.path.as_deref()) {
            if path.to_ascii_lowercase().ends_with(".lnk") {
                if let Ok(resolved) = crate::application::location::reveal_target(path) {
                    resolved_target.path = Some(resolved.to_string_lossy().into_owned());
                }
            }
        }

        let snapshot = crate::process_manager::enumerate_snapshot();
        let pids =
            match_process_candidates(Os::Windows, &resolved_target, &snapshot, std::process::id())?;

        if !force {
            let mut state = CloseWindowState {
                target_pids: pids.iter().copied().collect(),
                closed_pids: HashSet::new(),
            };
            unsafe {
                let _ = EnumWindows(Some(enum_close_proc), LPARAM(&mut state as *mut _ as isize));
            }
            if !state.closed_pids.is_empty() {
                let closed: Vec<u32> = pids
                    .into_iter()
                    .filter(|pid| state.closed_pids.contains(pid))
                    .collect();
                return Ok(QuitApplicationResult {
                    terminated: true,
                    pids: closed,
                });
            }
        }

        let mut sys = System::new_with_specifics(
            RefreshKind::new().with_processes(ProcessRefreshKind::new()),
        );
        sys.refresh_processes(ProcessesToUpdate::All);

        let mut signaled = Vec::new();
        for pid in pids {
            if let Some(proc) = sys.process(Pid::from_u32(pid)) {
                let ok = if force {
                    proc.kill_with(Signal::Kill).unwrap_or_else(|| proc.kill())
                } else {
                    proc.kill_with(Signal::Term).unwrap_or_else(|| proc.kill())
                };
                if ok {
                    signaled.push(pid);
                }
            }
        }

        if signaled.is_empty() {
            return Err(AppError::Platform(
                "Failed to terminate running application".into(),
            ));
        }

        Ok(QuitApplicationResult {
            terminated: true,
            pids: signaled,
        })
    }
}

#[cfg(target_os = "linux")]
mod linux_impl {
    use super::*;
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, RefreshKind, Signal, System};

    pub fn quit_application(
        target: &AppQuitTarget,
        force: bool,
    ) -> Result<QuitApplicationResult, AppError> {
        let snapshot = crate::process_manager::enumerate_snapshot();
        let pids = match_process_candidates(Os::Linux, target, &snapshot, std::process::id())?;

        let mut sys = System::new_with_specifics(
            RefreshKind::new().with_processes(ProcessRefreshKind::new()),
        );
        sys.refresh_processes(ProcessesToUpdate::All);

        let mut signaled = Vec::new();
        for pid in pids {
            if let Some(proc) = sys.process(Pid::from_u32(pid)) {
                let ok = if force {
                    proc.kill_with(Signal::Kill).unwrap_or_else(|| proc.kill())
                } else {
                    proc.kill_with(Signal::Term).unwrap_or_else(|| proc.kill())
                };
                if ok {
                    signaled.push(pid);
                }
            }
        }

        if signaled.is_empty() {
            return Err(AppError::Platform(
                "Failed to terminate running application".into(),
            ));
        }

        Ok(QuitApplicationResult {
            terminated: true,
            pids: signaled,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn raw(pid: u32, name: &str, exe_path: &str, owner: &str) -> RawProcess {
        RawProcess {
            pid,
            parent_pid: None,
            name: name.to_string(),
            cpu_percent: 0.0,
            memory_bytes: 0,
            exe_path: exe_path.to_string(),
            owner: owner.to_string(),
        }
    }

    #[test]
    fn validate_target_rejects_empty_and_whitespace() {
        let err = validate_target(&AppQuitTarget::default()).unwrap_err();
        assert!(matches!(err, AppError::Validation(_)));

        let blank = AppQuitTarget {
            bundle_id: Some("   ".into()),
            path: Some(String::new()),
            name: Some("\t".into()),
        };
        assert!(matches!(
            validate_target(&blank).unwrap_err(),
            AppError::Validation(_)
        ));
    }

    #[test]
    fn is_self_target_detects_pid_and_bundle_id() {
        assert!(is_self_target(100, 100, None, None));
        assert!(is_self_target(
            100,
            200,
            Some("com.meridian.launcher"),
            Some("COM.MERIDIAN.LAUNCHER")
        ));
        assert!(!is_self_target(
            100,
            200,
            Some("com.meridian.launcher"),
            Some("com.apple.Safari")
        ));
    }

    #[test]
    fn macos_protected_app_guardrail() {
        assert!(is_macos_protected_app(
            Some("Finder"),
            Some("com.apple.finder"),
            Some("/System/Library/CoreServices/Finder.app")
        ));
        assert!(is_macos_protected_app(
            Some("Dock"),
            Some("com.apple.dock"),
            None
        ));
        assert!(!is_macos_protected_app(
            Some("Safari"),
            Some("com.apple.Safari"),
            Some("/Applications/Safari.app")
        ));
    }

    #[test]
    fn match_process_candidates_matches_windows_and_linux_apps() {
        let procs = vec![
            raw(42, "firefox", "/usr/bin/firefox", "alice"),
            raw(43, "firefox", "/usr/bin/firefox", "alice"),
            raw(1, "systemd", "/sbin/init", "root"),
        ];
        let target = AppQuitTarget {
            bundle_id: Some("firefox".into()),
            path: None,
            name: Some("Firefox".into()),
        };
        let pids = match_process_candidates(Os::Linux, &target, &procs, 999).unwrap();
        assert_eq!(pids, vec![42, 43]);

        let win_procs = vec![raw(
            77,
            "Code.exe",
            r"C:\Users\alice\AppData\Local\Programs\Microsoft VS Code\Code.exe",
            "alice",
        )];
        let win_target = AppQuitTarget {
            bundle_id: None,
            path: Some(r"C:\Users\alice\AppData\Local\Programs\Microsoft VS Code\Code.exe".into()),
            name: Some("Visual Studio Code".into()),
        };
        let win_pids = match_process_candidates(Os::Windows, &win_target, &win_procs, 999).unwrap();
        assert_eq!(win_pids, vec![77]);
    }

    #[test]
    fn match_process_candidates_rejects_self_and_protected() {
        let procs = vec![
            raw(10, "meridian", "/usr/bin/meridian", "alice"),
            raw(1, "init", "/sbin/init", "root"),
        ];
        let self_target = AppQuitTarget {
            name: Some("meridian".into()),
            ..Default::default()
        };
        let err = match_process_candidates(Os::Linux, &self_target, &procs, 10).unwrap_err();
        assert!(matches!(err, AppError::Validation(_)));

        let init_target = AppQuitTarget {
            name: Some("init".into()),
            ..Default::default()
        };
        let err = match_process_candidates(Os::Linux, &init_target, &procs, 999).unwrap_err();
        assert!(matches!(err, AppError::Permission(_)));

        let missing = AppQuitTarget {
            name: Some("not-running".into()),
            ..Default::default()
        };
        let err = match_process_candidates(Os::Linux, &missing, &procs, 999).unwrap_err();
        assert!(matches!(err, AppError::NotFound(_)));
    }
}
