//! Terminal detection, terminal-tab execution, and bounded inline shell execution
//! for Script Commands and the ad-hoc `> command` runner.

use crate::error::AppError;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

const INLINE_DEFAULT_TIMEOUT_SECS: u64 = 30;
const INLINE_MAX_OUTPUT_BYTES: usize = 256 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalAppInfo {
    pub id: String,
    pub name: String,
    pub bundle_id: Option<String>,
    pub installed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InlineCommandOutput {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
    pub duration_ms: u64,
    pub timed_out: bool,
}

#[cfg(target_os = "macos")]
struct MacTerminalSpec {
    id: &'static str,
    name: &'static str,
    bundle_id: &'static str,
    app_paths: &'static [&'static str],
}

#[cfg(target_os = "macos")]
const MAC_TERMINALS: &[MacTerminalSpec] = &[
    MacTerminalSpec {
        id: "terminal",
        name: "Terminal",
        bundle_id: "com.apple.Terminal",
        app_paths: &["/System/Applications/Utilities/Terminal.app"],
    },
    MacTerminalSpec {
        id: "iterm",
        name: "iTerm2",
        bundle_id: "com.googlecode.iterm2",
        app_paths: &["/Applications/iTerm.app"],
    },
    MacTerminalSpec {
        id: "ghostty",
        name: "Ghostty",
        bundle_id: "com.mitchellh.ghostty",
        app_paths: &["/Applications/Ghostty.app"],
    },
    MacTerminalSpec {
        id: "warp",
        name: "Warp",
        bundle_id: "dev.warp.Warp-Stable",
        app_paths: &["/Applications/Warp.app"],
    },
    MacTerminalSpec {
        id: "wezterm",
        name: "WezTerm",
        bundle_id: "com.github.wez.wezterm",
        app_paths: &["/Applications/WezTerm.app"],
    },
    MacTerminalSpec {
        id: "kitty",
        name: "Kitty",
        bundle_id: "net.kovidgoyal.kitty",
        app_paths: &["/Applications/kitty.app", "/Applications/Kitty.app"],
    },
    MacTerminalSpec {
        id: "alacritty",
        name: "Alacritty",
        bundle_id: "org.alacritty",
        app_paths: &["/Applications/Alacritty.app"],
    },
    MacTerminalSpec {
        id: "hyper",
        name: "Hyper",
        bundle_id: "co.zeit.hyper",
        app_paths: &["/Applications/Hyper.app"],
    },
];

/// Quote a string as a single POSIX shell token (`'...'`, escaping embedded single quotes).
pub fn shell_single_quote(value: &str) -> String {
    let escaped = value.replace('\'', "'\"'\"'");
    format!("'{escaped}'")
}

/// Expand a leading `~` directory path using the current user's home folder.
pub fn expand_tilde(path: &str) -> PathBuf {
    if path == "~" {
        return dirs::home_dir().unwrap_or_else(|| PathBuf::from(path));
    }
    if let Some(rest) = path.strip_prefix("~/") {
        if let Some(home) = dirs::home_dir() {
            return home.join(rest);
        }
    }
    PathBuf::from(path)
}

/// Format `<script_path> <arg1> <arg2>...` safely with single-quote escaping.
pub fn build_script_command_line(script_path: &str, args: &[String]) -> String {
    let mut parts = Vec::with_capacity(1 + args.len());
    parts.push(shell_single_quote(script_path));
    for arg in args {
        parts.push(shell_single_quote(arg));
    }
    parts.join(" ")
}

fn prepend_cd_if_present(command_line: &str, working_dir: Option<&str>) -> String {
    let trimmed_dir = working_dir.map(str::trim).filter(|s| !s.is_empty());
    match trimmed_dir {
        Some(dir) => {
            let expanded = expand_tilde(dir);
            let quoted_dir = shell_single_quote(&expanded.to_string_lossy());
            format!("cd {quoted_dir} && {command_line}")
        }
        None => command_line.to_string(),
    }
}

/// Return installed terminal applications available on this OS.
pub fn detect_installed_terminals() -> Vec<TerminalAppInfo> {
    #[cfg(target_os = "macos")]
    {
        let home_apps = dirs::home_dir().map(|h| h.join("Applications"));
        MAC_TERMINALS
            .iter()
            .filter_map(|spec| {
                let mut found = spec.app_paths.iter().any(|p| Path::new(p).exists());
                if !found {
                    if let Some(ref user_apps) = home_apps {
                        for app_path in spec.app_paths {
                            if let Some(file_name) = Path::new(app_path).file_name() {
                                if user_apps.join(file_name).exists() {
                                    found = true;
                                    break;
                                }
                            }
                        }
                    }
                }
                if !found {
                    return None;
                }
                Some(TerminalAppInfo {
                    id: spec.id.to_string(),
                    name: spec.name.to_string(),
                    bundle_id: Some(spec.bundle_id.to_string()),
                    installed: true,
                })
            })
            .collect()
    }

    #[cfg(target_os = "windows")]
    {
        let mut out = Vec::new();
        if which_exists("wt") {
            out.push(TerminalAppInfo {
                id: "wt".to_string(),
                name: "Windows Terminal".to_string(),
                bundle_id: None,
                installed: true,
            });
        }
        out.push(TerminalAppInfo {
            id: "powershell".to_string(),
            name: "PowerShell".to_string(),
            bundle_id: None,
            installed: true,
        });
        out.push(TerminalAppInfo {
            id: "cmd".to_string(),
            name: "Command Prompt".to_string(),
            bundle_id: None,
            installed: true,
        });
        out
    }

    #[cfg(target_os = "linux")]
    {
        let candidates = [
            ("ghostty", "Ghostty"),
            ("kitty", "Kitty"),
            ("alacritty", "Alacritty"),
            ("wezterm", "WezTerm"),
            ("gnome-terminal", "GNOME Terminal"),
            ("konsole", "Konsole"),
            ("x-terminal-emulator", "System Terminal"),
        ];
        candidates
            .iter()
            .filter(|(bin, _)| which_exists(bin))
            .map(|(bin, name)| TerminalAppInfo {
                id: (*bin).to_string(),
                name: (*name).to_string(),
                bundle_id: None,
                installed: true,
            })
            .collect()
    }
}

#[cfg(not(target_os = "macos"))]
fn which_exists(bin: &str) -> bool {
    let Some(path_var) = std::env::var_os("PATH") else {
        return false;
    };
    for dir in std::env::split_paths(&path_var) {
        let candidate = dir.join(bin);
        if candidate.is_file() {
            return true;
        }
        #[cfg(target_os = "windows")]
        if dir.join(format!("{bin}.exe")).is_file() {
            return true;
        }
    }
    false
}

/// Open the user's chosen terminal application and execute `command_line`.
pub fn run_in_terminal(
    terminal_id: Option<&str>,
    command_line: &str,
    working_dir: Option<&str>,
) -> Result<(), AppError> {
    let trimmed = command_line.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation(
            "Command line cannot be empty".to_string(),
        ));
    }
    let full_cmd = prepend_cd_if_present(trimmed, working_dir);
    let chosen = terminal_id
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "auto");

    #[cfg(target_os = "macos")]
    {
        run_in_macos_terminal(chosen, &full_cmd)
    }

    #[cfg(target_os = "windows")]
    {
        run_in_windows_terminal(chosen, &full_cmd)
    }

    #[cfg(target_os = "linux")]
    {
        run_in_linux_terminal(chosen, &full_cmd)
    }
}

/// Quote a script path + args cleanly and execute inside the user's chosen terminal.
pub fn run_script_in_terminal(
    terminal_id: Option<&str>,
    script_path: &str,
    args: &[String],
    working_dir: Option<&str>,
) -> Result<(), AppError> {
    let effective_dir = working_dir
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| Path::new(script_path).parent().and_then(|p| p.to_str()));
    let cmd = build_script_command_line(script_path, args);
    run_in_terminal(terminal_id, &cmd, effective_dir)
}

#[cfg(target_os = "macos")]
fn escape_applescript_string(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

#[cfg(target_os = "macos")]
fn write_temp_command_wrapper(full_cmd: &str) -> Result<PathBuf, AppError> {
    use std::os::unix::fs::PermissionsExt;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let file_path = std::env::temp_dir().join(format!("meridian-term-{stamp}.command"));
    let user_shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    let body = format!(
        "#!/bin/sh\n{full_cmd}\n_meridian_status=$?\necho \"\"\necho \"[Meridian] exited with status $_meridian_status\"\nexec {}\n",
        shell_single_quote(&user_shell)
    );
    std::fs::write(&file_path, body)?;
    let mut perms = std::fs::metadata(&file_path)?.permissions();
    perms.set_mode(0o700);
    std::fs::set_permissions(&file_path, perms)?;
    Ok(file_path)
}

#[cfg(target_os = "macos")]
fn run_in_macos_terminal(chosen: Option<&str>, full_cmd: &str) -> Result<(), AppError> {
    let target = chosen.unwrap_or("terminal");
    let user_shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    let interactive_tail = format!(
        "{full_cmd}; echo \"\"; echo \"[Meridian] exited with status $?\"; exec {}",
        shell_single_quote(&user_shell)
    );

    match target {
        "terminal" => {
            let escaped = escape_applescript_string(full_cmd);
            let script = format!(
                "tell application \"Terminal\"\n  activate\n  do script \"{escaped}\"\nend tell"
            );
            run_osascript(&script)
        }
        "iterm" => {
            let escaped = escape_applescript_string(full_cmd);
            let script = format!(
                "tell application \"iTerm\"\n  activate\n  try\n    create window with default profile\n    tell current session of current window to write text \"{escaped}\"\n  on error\n    if (count of windows) = 0 then\n      create window with default profile\n    end if\n    tell current session of current window to write text \"{escaped}\"\n  end try\nend tell"
            );
            run_osascript(&script)
        }
        "ghostty" => {
            spawn_open_with_args("Ghostty", &["-e", &user_shell, "-lc", &interactive_tail])
        }
        "wezterm" => spawn_open_with_args(
            "WezTerm",
            &["start", "--", &user_shell, "-lc", &interactive_tail],
        ),
        "kitty" => spawn_open_with_args("kitty", &[&user_shell, "-lc", &interactive_tail]),
        "alacritty" => {
            spawn_open_with_args("Alacritty", &["-e", &user_shell, "-lc", &interactive_tail])
        }
        "warp" | "hyper" => {
            let app_name = if target == "warp" { "Warp" } else { "Hyper" };
            let wrapper = write_temp_command_wrapper(full_cmd)?;
            let wrapper_str = wrapper.to_string_lossy().to_string();
            spawn_open_app_file(app_name, &wrapper_str)
        }
        other => {
            let wrapper = write_temp_command_wrapper(full_cmd)?;
            let wrapper_str = wrapper.to_string_lossy().to_string();
            spawn_open_app_file(other, &wrapper_str)
        }
    }
}

#[cfg(target_os = "macos")]
fn run_osascript(script: &str) -> Result<(), AppError> {
    let out = std::process::Command::new("osascript")
        .arg("-e")
        .arg(script)
        .output()?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(AppError::Other(format!(
            "Failed to launch terminal via AppleScript: {}",
            stderr.trim()
        )));
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn spawn_open_with_args(app_name: &str, args: &[&str]) -> Result<(), AppError> {
    let mut cmd = std::process::Command::new("open");
    cmd.arg("-na").arg(app_name).arg("--args");
    for arg in args {
        cmd.arg(arg);
    }
    let out = cmd.output()?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(AppError::Other(format!(
            "Failed to open {app_name}: {}",
            stderr.trim()
        )));
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn spawn_open_app_file(app_name: &str, file_path: &str) -> Result<(), AppError> {
    let out = std::process::Command::new("open")
        .arg("-a")
        .arg(app_name)
        .arg(file_path)
        .output()?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(AppError::Other(format!(
            "Failed to open {app_name}: {}",
            stderr.trim()
        )));
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn run_in_windows_terminal(chosen: Option<&str>, full_cmd: &str) -> Result<(), AppError> {
    let target = chosen.unwrap_or("wt");
    match target {
        "powershell" => {
            std::process::Command::new("powershell")
                .args(["-NoExit", "-Command", full_cmd])
                .spawn()?;
        }
        "cmd" => {
            std::process::Command::new("cmd")
                .args(["/K", full_cmd])
                .spawn()?;
        }
        _ => {
            if std::process::Command::new("wt")
                .args(["cmd", "/K", full_cmd])
                .spawn()
                .is_err()
            {
                std::process::Command::new("cmd")
                    .args(["/K", full_cmd])
                    .spawn()?;
            }
        }
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn run_in_linux_terminal(chosen: Option<&str>, full_cmd: &str) -> Result<(), AppError> {
    let user_shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string());
    let interactive_tail = format!("{full_cmd}; exec {}", shell_single_quote(&user_shell));
    let bin = chosen.unwrap_or_else(|| {
        detect_installed_terminals()
            .into_iter()
            .next()
            .map(|t| match t.id.as_str() {
                "ghostty" => "ghostty",
                "kitty" => "kitty",
                "alacritty" => "alacritty",
                "wezterm" => "wezterm",
                "gnome-terminal" => "gnome-terminal",
                "konsole" => "konsole",
                _ => "x-terminal-emulator",
            })
            .unwrap_or("x-terminal-emulator")
    });
    match bin {
        "wezterm" => {
            std::process::Command::new(bin)
                .args(["start", "--", &user_shell, "-lc", &interactive_tail])
                .spawn()?;
        }
        "kitty" => {
            std::process::Command::new(bin)
                .args([&user_shell, "-lc", &interactive_tail])
                .spawn()?;
        }
        "gnome-terminal" => {
            std::process::Command::new(bin)
                .args(["--", &user_shell, "-lc", &interactive_tail])
                .spawn()?;
        }
        _ => {
            std::process::Command::new(bin)
                .args(["-e", &user_shell, "-lc", &interactive_tail])
                .spawn()?;
        }
    }
    Ok(())
}

fn truncate_utf8(bytes: &[u8], limit: usize) -> String {
    if bytes.len() <= limit {
        return String::from_utf8_lossy(bytes).into_owned();
    }
    let mut s = String::from_utf8_lossy(&bytes[..limit]).into_owned();
    s.push_str("\n… [output truncated]");
    s
}

/// Execute a shell command inline (off-UI) with bounded timeout and capped output.
pub async fn run_inline_shell_command(
    command: String,
    working_dir: Option<String>,
    timeout_secs: Option<u64>,
) -> Result<InlineCommandOutput, AppError> {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation("Command cannot be empty".to_string()));
    }

    let timeout = Duration::from_secs(
        timeout_secs
            .unwrap_or(INLINE_DEFAULT_TIMEOUT_SECS)
            .clamp(1, 300),
    );
    let started = Instant::now();

    #[cfg(unix)]
    let mut child = {
        let user_shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
        let mut cmd = tokio::process::Command::new(user_shell);
        cmd.arg("-lc").arg(trimmed);
        if let Some(dir) = working_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let expanded = expand_tilde(dir);
            if expanded.is_dir() {
                cmd.current_dir(expanded);
            }
        }
        cmd.stdout(std::process::Stdio::piped());
        cmd.stderr(std::process::Stdio::piped());
        cmd.stdin(std::process::Stdio::null());
        cmd.kill_on_drop(true);
        cmd.spawn()?
    };

    #[cfg(target_os = "windows")]
    let mut child = {
        let mut cmd = tokio::process::Command::new("powershell");
        cmd.args(["-NoProfile", "-Command", trimmed]);
        if let Some(dir) = working_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let expanded = expand_tilde(dir);
            if expanded.is_dir() {
                cmd.current_dir(expanded);
            }
        }
        cmd.stdout(std::process::Stdio::piped());
        cmd.stderr(std::process::Stdio::piped());
        cmd.stdin(std::process::Stdio::null());
        cmd.kill_on_drop(true);
        cmd.spawn()?
    };

    use tokio::io::AsyncReadExt;
    let mut stdout_reader = child.stdout.take();
    let mut stderr_reader = child.stderr.take();

    let wait_fut = async {
        let out_fut = async {
            let mut buf = Vec::new();
            if let Some(ref mut r) = stdout_reader {
                let _ = r.read_to_end(&mut buf).await;
            }
            buf
        };
        let err_fut = async {
            let mut buf = Vec::new();
            if let Some(ref mut r) = stderr_reader {
                let _ = r.read_to_end(&mut buf).await;
            }
            buf
        };
        let (out_bytes, err_bytes, status) = tokio::join!(out_fut, err_fut, child.wait());
        (out_bytes, err_bytes, status)
    };

    match tokio::time::timeout(timeout, wait_fut).await {
        Ok((out_bytes, err_bytes, status_res)) => {
            let status = status_res?;
            Ok(InlineCommandOutput {
                stdout: truncate_utf8(&out_bytes, INLINE_MAX_OUTPUT_BYTES),
                stderr: truncate_utf8(&err_bytes, INLINE_MAX_OUTPUT_BYTES),
                exit_code: status.code().unwrap_or(-1),
                duration_ms: started.elapsed().as_millis() as u64,
                timed_out: false,
            })
        }
        Err(_) => {
            let _ = child.kill().await;
            Ok(InlineCommandOutput {
                stdout: String::new(),
                stderr: format!("Command timed out after {}s.", timeout.as_secs()),
                exit_code: 124,
                duration_ms: started.elapsed().as_millis() as u64,
                timed_out: true,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_arguments_safely() {
        assert_eq!(shell_single_quote("hello"), "'hello'");
        assert_eq!(shell_single_quote("it's ok"), "'it'\"'\"'s ok'");
    }

    #[test]
    fn builds_script_command_line_with_args() {
        let cmd = build_script_command_line(
            "/Users/me/My Scripts/deploy.sh",
            &["main".to_string(), "two words".to_string()],
        );
        assert_eq!(cmd, "'/Users/me/My Scripts/deploy.sh' 'main' 'two words'");
    }

    #[tokio::test]
    async fn inline_shell_command_captures_stdout_and_exit_code() {
        let out = run_inline_shell_command("echo meridian_inline_ok".into(), None, Some(5))
            .await
            .unwrap();
        assert_eq!(out.exit_code, 0);
        assert!(!out.timed_out);
        assert!(out.stdout.contains("meridian_inline_ok"));
    }

    #[tokio::test]
    async fn empty_inline_command_fails_validation() {
        let err = run_inline_shell_command("   ".into(), None, Some(5))
            .await
            .unwrap_err();
        assert!(matches!(err, AppError::Validation(_)));
    }
}
