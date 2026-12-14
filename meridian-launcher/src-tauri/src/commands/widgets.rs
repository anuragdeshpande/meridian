//! Lightweight system metrics snapshot for Root Search widgets.

use crate::error::AppError;
use serde::Serialize;
use std::sync::{LazyLock, Mutex};
use sysinfo::{CpuRefreshKind, MemoryRefreshKind, RefreshKind, System};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemMetricsSnapshot {
    pub cpu_percent: f32,
    pub memory_used_gb: f32,
    pub memory_total_gb: f32,
    pub memory_percent: f32,
    pub battery_percent: Option<f32>,
    pub battery_charging: Option<bool>,
}

static METRICS_SYS: LazyLock<Mutex<Option<System>>> = LazyLock::new(|| Mutex::new(None));

fn clamp_percent(val: f32) -> f32 {
    if !val.is_finite() {
        0.0
    } else {
        val.clamp(0.0, 100.0)
    }
}

#[cfg(any(target_os = "macos", test))]
fn parse_pmset_battery(output: &str) -> (Option<f32>, Option<bool>) {
    let mut percent: Option<f32> = None;
    let mut charging: Option<bool> = None;

    for line in output.lines() {
        let trimmed = line.trim();
        if !trimmed.contains('%') {
            continue;
        }
        if let Some(pct_idx) = trimmed.find('%') {
            let before = &trimmed[..pct_idx];
            let digits: String = before
                .chars()
                .rev()
                .take_while(|c| c.is_ascii_digit() || *c == '.')
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect();
            if let Ok(parsed) = digits.parse::<f32>() {
                percent = Some(clamp_percent(parsed));
            }
        }
        let lower = trimmed.to_ascii_lowercase();
        if lower.contains("discharging") {
            charging = Some(false);
        } else if lower.contains("charging")
            || lower.contains("charged")
            || lower.contains("finishing charge")
        {
            charging = Some(true);
        }
        if percent.is_some() {
            break;
        }
    }

    (percent, charging)
}

fn read_battery_status() -> (Option<f32>, Option<bool>) {
    #[cfg(target_os = "macos")]
    {
        if let Ok(output) = std::process::Command::new("pmset")
            .args(["-g", "batt"])
            .output()
        {
            if output.status.success() {
                let text = String::from_utf8_lossy(&output.stdout);
                return parse_pmset_battery(&text);
            }
        }
    }
    (None, None)
}

fn collect_snapshot_sync() -> SystemMetricsSnapshot {
    let is_first = METRICS_SYS.lock().map(|g| g.is_none()).unwrap_or(true);

    if is_first {
        let mut sys = System::new_with_specifics(
            RefreshKind::new()
                .with_cpu(CpuRefreshKind::everything())
                .with_memory(MemoryRefreshKind::everything()),
        );
        sys.refresh_cpu_usage();
        std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        if let Ok(mut guard) = METRICS_SYS.lock() {
            *guard = Some(sys);
        }
    }

    let (cpu_percent, used_bytes, total_bytes) = if let Ok(mut guard) = METRICS_SYS.lock() {
        if let Some(sys) = guard.as_mut() {
            sys.refresh_cpu_usage();
            sys.refresh_memory();
            (
                sys.global_cpu_usage(),
                sys.used_memory(),
                sys.total_memory(),
            )
        } else {
            (0.0, 0, 0)
        }
    } else {
        (0.0, 0, 0)
    };

    const GIB: f64 = 1024.0 * 1024.0 * 1024.0;
    let total_gb = (total_bytes as f64 / GIB) as f32;
    let used_gb = (used_bytes as f64 / GIB) as f32;
    let mem_pct = if total_bytes > 0 {
        ((used_bytes as f64 / total_bytes as f64) * 100.0) as f32
    } else {
        0.0
    };

    let (battery_percent, battery_charging) = read_battery_status();

    SystemMetricsSnapshot {
        cpu_percent: clamp_percent(cpu_percent),
        memory_used_gb: (used_gb * 10.0).round() / 10.0,
        memory_total_gb: (total_gb * 10.0).round() / 10.0,
        memory_percent: clamp_percent(mem_pct),
        battery_percent,
        battery_charging,
    }
}

#[tauri::command]
pub async fn widgets_get_system_snapshot() -> Result<SystemMetricsSnapshot, AppError> {
    tokio::task::spawn_blocking(collect_snapshot_sync)
        .await
        .map_err(|e| AppError::Other(format!("Failed collecting system metrics: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_percentages_safely() {
        assert_eq!(clamp_percent(-12.5), 0.0);
        assert_eq!(clamp_percent(42.5), 42.5);
        assert_eq!(clamp_percent(140.0), 100.0);
        assert_eq!(clamp_percent(f32::NAN), 0.0);
    }

    #[test]
    fn parses_pmset_battery_charging_and_discharging() {
        let charging_out = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=123)\t88%; charging; 0:32 remaining present: true\n";
        assert_eq!(parse_pmset_battery(charging_out), (Some(88.0), Some(true)));

        let battery_out = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=123)\t64%; discharging; 4:10 remaining present: true\n";
        assert_eq!(parse_pmset_battery(battery_out), (Some(64.0), Some(false)));

        let desktop_out = "Now drawing from 'AC Power'\n";
        assert_eq!(parse_pmset_battery(desktop_out), (None, None));
    }
}
