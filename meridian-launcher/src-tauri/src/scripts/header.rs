use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::extensions::CommandArgument;

/// Lowest legal refreshTime; Raycast parity.
pub const MIN_REFRESH_TIME_SECONDS: u64 = 10;

/// Execution mode declared by `# @meridian.mode <value>` or `# @raycast.mode <value>`.
/// Mirrors Raycast's `mode` script directive. `Compact` is the default when no
/// directive is present.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum ScriptMode {
    Silent,
    #[default]
    Compact,
    FullOutput,
    Inline,
    Terminal,
}

#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedScriptHeader {
    pub title: Option<String>,
    pub icon: Option<String>,
    pub arguments: Vec<CommandArgument>,
    /// Names from `@meridian.requireAnyOf` / `@raycast.requireAnyOf`, validated against the declared
    /// arguments with the same rules as a manifest group.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub require_any_of: Option<Vec<String>>,
    /// Declared execution mode. Defaults to `Compact` when the script
    /// omits `@meridian.mode` / `@raycast.mode`.
    #[serde(default)]
    pub mode: ScriptMode,
    /// `Some(seconds)` when the script declared a refreshTime,
    /// already clamped to the 10s floor. `None` when absent.
    #[serde(default)]
    pub refresh_time_seconds: Option<u64>,
    /// True iff the declared refreshTime was below the 10s floor and got
    /// clamped on the way through the parser.
    #[serde(default)]
    pub refresh_time_clamped: bool,
    /// Optional Raycast/Meridian package grouping label (`@raycast.packageName`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub package_name: Option<String>,
    /// Optional working directory override (`@raycast.currentDirectoryPath`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current_directory_path: Option<String>,
    /// Confirmation gate (`@raycast.needsConfirmation true`).
    #[serde(default)]
    pub needs_confirmation: bool,
}

#[derive(Debug, Error, PartialEq)]
pub enum HeaderError {
    #[error("invalid argument JSON on line {line}: {message}")]
    InvalidArgumentJson { line: usize, message: String },
    #[error("argument index {index} out of range (must be 1, 2, or 3)")]
    InvalidArgumentIndex { index: u32 },
    #[error("duplicate argument index {index}")]
    DuplicateArgumentIndex { index: u32 },
    #[error(
        "invalid mode value '{value}' (expected silent | compact | fullOutput | inline | terminal)"
    )]
    InvalidMode { value: String },
    #[error("invalid requireAnyOf on line {line}: {message}")]
    InvalidRequireAnyOf { line: usize, message: String },
    #[error("invalid refreshTime '{value}' (expected <N><s|m|h|d>, e.g. 30s or 5m)")]
    InvalidRefreshTime { value: String },
}

fn strip_directive<'a>(body: &'a str, key: &str) -> Option<&'a str> {
    for prefix in ["@meridian.", "@raycast."] {
        if let Some(after_ns) = body.strip_prefix(prefix) {
            if let Some(rest) = after_ns.strip_prefix(key) {
                return Some(rest);
            }
        }
    }
    None
}

fn normalize_raycast_argument_json(raw: &str, index: u32) -> Result<CommandArgument, String> {
    let mut val: serde_json::Value = serde_json::from_str(raw).map_err(|e| e.to_string())?;
    if let Some(obj) = val.as_object_mut() {
        let missing_name = obj
            .get("name")
            .and_then(|v| v.as_str())
            .is_none_or(|s| s.trim().is_empty());
        if missing_name {
            let derived = obj
                .get("placeholder")
                .and_then(|v| v.as_str())
                .map(|p| {
                    let cleaned: String = p
                        .trim()
                        .to_lowercase()
                        .chars()
                        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
                        .collect();
                    cleaned.trim_matches('_').to_string()
                })
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| format!("arg{index}"));
            obj.insert("name".to_string(), serde_json::Value::String(derived));
        }
        if !obj.contains_key("required") {
            if let Some(optional) = obj.get("optional").and_then(|v| v.as_bool()) {
                obj.insert("required".to_string(), serde_json::Value::Bool(!optional));
            }
        }
    }
    serde_json::from_value::<CommandArgument>(val).map_err(|e| e.to_string())
}

/// Parse Raycast- and Meridian-compatible script metadata headers from the top of a script file.
pub fn parse_header(content: &str) -> Result<ParsedScriptHeader, HeaderError> {
    let mut header = ParsedScriptHeader::default();
    let mut seen_argument_indices: std::collections::HashSet<u32> = Default::default();
    let mut argument_pairs: Vec<(u32, CommandArgument)> = Vec::new();
    let mut require_any_of: Option<(usize, Vec<String>)> = None;

    for (idx, raw_line) in content.lines().enumerate() {
        let line_no = idx + 1;
        let line = raw_line.trim_end_matches('\r').trim_start();

        // Shebang only allowed on line 1
        if line_no == 1 && line.starts_with("#!") {
            continue;
        }

        // Header section ends at the first non-shebang, non-comment line.
        // Support `#` (bash/python/ruby) and `//` (node/swift/applescript-style).
        let body = if line.starts_with('#') {
            line.trim_start_matches('#').trim_start()
        } else if let Some(rest) = line.strip_prefix("//") {
            rest.trim_start()
        } else {
            break;
        };

        if let Some(value) = strip_directive(body, "title ") {
            header.title = Some(value.trim().to_string());
        } else if let Some(value) = strip_directive(body, "icon ") {
            header.icon = Some(value.trim().to_string());
        } else if let Some(value) = strip_directive(body, "mode ") {
            header.mode = parse_mode(value.trim())?;
        } else if let Some(value) = strip_directive(body, "packageName ") {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                header.package_name = Some(trimmed.to_string());
            }
        } else if let Some(value) = strip_directive(body, "currentDirectoryPath ") {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                header.current_directory_path = Some(trimmed.to_string());
            }
        } else if let Some(value) = strip_directive(body, "needsConfirmation ") {
            header.needs_confirmation = value.trim().eq_ignore_ascii_case("true");
        } else if let Some(value) = strip_directive(body, "requireAnyOf ") {
            let group = serde_json::from_str::<Vec<String>>(value.trim()).map_err(|e| {
                HeaderError::InvalidRequireAnyOf {
                    line: line_no,
                    message: e.to_string(),
                }
            })?;
            require_any_of = Some((line_no, group));
        } else if let Some(value) = strip_directive(body, "refreshTime ") {
            let (secs, clamped) = parse_refresh_time(value.trim())?;
            header.refresh_time_seconds = Some(secs);
            header.refresh_time_clamped = clamped;
        } else if let Some(rest) =
            strip_directive(body, "argument:").or_else(|| strip_directive(body, "argument"))
        {
            // Read digits for the index
            let digit_end = rest
                .find(|c: char| !c.is_ascii_digit())
                .unwrap_or(rest.len());
            if digit_end == 0 {
                continue;
            }
            let digits = &rest[..digit_end];
            let index: u32 = digits.parse().unwrap_or(0);

            if index == 0 || index > 3 {
                return Err(HeaderError::InvalidArgumentIndex { index });
            }

            if !seen_argument_indices.insert(index) {
                return Err(HeaderError::DuplicateArgumentIndex { index });
            }

            let json_str = rest[digit_end..].trim_start();
            let parsed = normalize_raycast_argument_json(json_str, index).map_err(|message| {
                HeaderError::InvalidArgumentJson {
                    line: line_no,
                    message,
                }
            })?;

            argument_pairs.push((index, parsed));
        }
        // Other comment content is silently ignored
    }

    argument_pairs.sort_by_key(|(i, _)| *i);
    header.arguments = argument_pairs.into_iter().map(|(_, a)| a).collect();

    // Validated here rather than at registration so one bad group skips its
    // own script with a header diagnostic instead of failing the whole batch.
    if let Some((line, group)) = require_any_of {
        crate::extensions::validate_require_any_of(&group, &header.arguments)
            .map_err(|message| HeaderError::InvalidRequireAnyOf { line, message })?;
        header.require_any_of = Some(group);
    }
    Ok(header)
}

fn parse_mode(value: &str) -> Result<ScriptMode, HeaderError> {
    match value {
        "silent" => Ok(ScriptMode::Silent),
        "compact" => Ok(ScriptMode::Compact),
        "fullOutput" => Ok(ScriptMode::FullOutput),
        "inline" => Ok(ScriptMode::Inline),
        "terminal" => Ok(ScriptMode::Terminal),
        other => Err(HeaderError::InvalidMode {
            value: other.to_string(),
        }),
    }
}

/// Parse a Raycast-style refreshTime token like `30s`, `5m`, `2h`, `1d`
/// into a count of seconds. Returns `(seconds, clamped)` — `clamped` is
/// true when the original value was below the 10s floor and the result
/// was raised to 10. Returns `InvalidRefreshTime` for unparseable tokens
/// or unknown unit suffixes.
fn parse_refresh_time(value: &str) -> Result<(u64, bool), HeaderError> {
    if value.is_empty() {
        return Err(HeaderError::InvalidRefreshTime {
            value: value.to_string(),
        });
    }
    // Split into numeric prefix + single-char unit suffix
    let bytes = value.as_bytes();
    let unit = *bytes
        .last()
        .ok_or_else(|| HeaderError::InvalidRefreshTime {
            value: value.to_string(),
        })?;
    let multiplier: u64 = match unit {
        b's' => 1,
        b'm' => 60,
        b'h' => 60 * 60,
        b'd' => 60 * 60 * 24,
        _ => {
            return Err(HeaderError::InvalidRefreshTime {
                value: value.to_string(),
            });
        }
    };
    let digits = &value[..value.len() - 1];
    let n: u64 = digits
        .parse()
        .map_err(|_| HeaderError::InvalidRefreshTime {
            value: value.to_string(),
        })?;
    let raw = n.saturating_mul(multiplier);
    if raw < MIN_REFRESH_TIME_SECONDS {
        Ok((MIN_REFRESH_TIME_SECONDS, true))
    } else {
        Ok((raw, false))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::extensions::CommandArgumentType;

    // ---- happy paths --------------------------------------------------------

    #[test]
    fn parses_empty_content_returns_default() {
        let result = parse_header("").unwrap();
        assert_eq!(
            result,
            ParsedScriptHeader {
                title: None,
                icon: None,
                arguments: vec![],
                require_any_of: None,
                mode: ScriptMode::Compact,
                refresh_time_seconds: None,
                refresh_time_clamped: false,
                package_name: None,
                current_directory_path: None,
                needs_confirmation: false,
            }
        );
    }

    #[test]
    fn parses_a_valid_require_any_of_group() {
        let content = "# @meridian.title Timer\n\
            # @meridian.argument:1 { \"name\": \"hours\", \"type\": \"number\" }\n\
            # @meridian.argument:2 { \"name\": \"minutes\", \"type\": \"number\" }\n\
            # @meridian.requireAnyOf [\"hours\", \"minutes\"]\n";
        let result = parse_header(content).unwrap();
        assert_eq!(
            result.require_any_of.as_deref(),
            Some(["hours".to_string(), "minutes".to_string()].as_slice())
        );
    }

    #[test]
    fn require_any_of_naming_an_undeclared_argument_is_a_header_error() {
        let content = "# @meridian.title Timer\n\
            # @meridian.argument:1 { \"name\": \"hours\", \"type\": \"number\" }\n\
            # @meridian.argument:2 { \"name\": \"minutes\", \"type\": \"number\" }\n\
            # @meridian.requireAnyOf [\"hours\", \"days\"]\n";
        let err = parse_header(content).unwrap_err();
        assert!(matches!(err, HeaderError::InvalidRequireAnyOf { .. }));
    }

    #[test]
    fn require_any_of_with_a_single_member_is_a_header_error() {
        let content = "# @meridian.title Timer\n\
            # @meridian.argument:1 { \"name\": \"hours\", \"type\": \"number\" }\n\
            # @meridian.requireAnyOf [\"hours\"]\n";
        let err = parse_header(content).unwrap_err();
        assert!(matches!(err, HeaderError::InvalidRequireAnyOf { .. }));
    }

    #[test]
    fn require_any_of_with_malformed_json_is_a_header_error() {
        let content = "# @meridian.title Timer\n# @meridian.requireAnyOf not-json\n";
        let err = parse_header(content).unwrap_err();
        assert!(matches!(
            err,
            HeaderError::InvalidRequireAnyOf { line: 2, .. }
        ));
    }

    #[test]
    fn parses_title_only() {
        let content = "# @meridian.title Hello World\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.title, Some("Hello World".to_string()));
        assert_eq!(result.icon, None);
        assert!(result.arguments.is_empty());
    }

    #[test]
    fn parses_shebang_then_title() {
        let content = "#!/bin/bash\n# @meridian.title Test\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.title, Some("Test".to_string()));
    }

    #[test]
    fn parses_title_with_extra_whitespace() {
        let content = "#  @meridian.title    Trimmed Value   \n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.title, Some("Trimmed Value".to_string()));
    }

    #[test]
    fn parses_icon() {
        let content = "# @meridian.icon icon:wave\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.icon, Some("icon:wave".to_string()));
        assert_eq!(result.title, None);
    }

    #[test]
    fn parses_one_argument() {
        let content =
            "# @meridian.argument:1 { \"name\": \"target\", \"type\": \"text\", \"required\": true }\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.arguments.len(), 1);
        let arg = &result.arguments[0];
        assert_eq!(arg.name, "target");
        assert_eq!(arg.argument_type, CommandArgumentType::Text);
        assert_eq!(arg.required, Some(true));
    }

    #[test]
    fn parses_three_arguments() {
        let content = concat!(
            "# @meridian.argument:1 { \"name\": \"first\", \"type\": \"text\", \"required\": true }\n",
            "# @meridian.argument:2 { \"name\": \"second\", \"type\": \"text\", \"required\": false }\n",
            "# @meridian.argument:3 { \"name\": \"third\", \"type\": \"number\", \"required\": false }\n",
        );
        let result = parse_header(content).unwrap();
        assert_eq!(result.arguments.len(), 3);
        assert_eq!(result.arguments[0].name, "first");
        assert_eq!(result.arguments[1].name, "second");
        assert_eq!(result.arguments[2].name, "third");
        assert_eq!(
            result.arguments[2].argument_type,
            CommandArgumentType::Number
        );
    }

    #[test]
    fn header_without_shebang_is_valid() {
        let content = "# @meridian.title Direct\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.title, Some("Direct".to_string()));
    }

    #[test]
    fn non_meridian_comments_ignored() {
        let content = concat!(
            "# this is just a comment\n",
            "# @meridian.title Real\n",
            "# something else\n",
        );
        let result = parse_header(content).unwrap();
        assert_eq!(result.title, Some("Real".to_string()));
        assert_eq!(result.icon, None);
        assert!(result.arguments.is_empty());
    }

    #[test]
    fn windows_line_endings_tolerated() {
        let content = "#!/bin/bash\r\n# @meridian.title Windows\r\n# @meridian.icon icon:wave\r\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.title, Some("Windows".to_string()));
        assert_eq!(result.icon, Some("icon:wave".to_string()));
    }

    #[test]
    fn body_after_header_is_ignored() {
        let content = concat!(
            "# @meridian.title T\n",
            "\n",
            "echo hello\n",
            "# @meridian.icon ignored\n",
        );
        let result = parse_header(content).unwrap();
        assert_eq!(result.title, Some("T".to_string()));
        assert_eq!(result.icon, None);
    }

    // ---- error paths --------------------------------------------------------

    #[test]
    fn argument_index_zero_rejected() {
        let content =
            "# @meridian.argument:0 { \"name\": \"x\", \"type\": \"text\", \"required\": false }\n";
        let err = parse_header(content).unwrap_err();
        assert_eq!(err, HeaderError::InvalidArgumentIndex { index: 0 });
    }

    #[test]
    fn argument_index_four_rejected() {
        let content =
            "# @meridian.argument:4 { \"name\": \"x\", \"type\": \"text\", \"required\": false }\n";
        let err = parse_header(content).unwrap_err();
        assert_eq!(err, HeaderError::InvalidArgumentIndex { index: 4 });
    }

    #[test]
    fn duplicate_argument_index_rejected() {
        let content = concat!(
            "# @meridian.argument:1 { \"name\": \"first\", \"type\": \"text\", \"required\": true }\n",
            "# @meridian.argument:1 { \"name\": \"second\", \"type\": \"text\", \"required\": false }\n",
        );
        let err = parse_header(content).unwrap_err();
        assert_eq!(err, HeaderError::DuplicateArgumentIndex { index: 1 });
    }

    #[test]
    fn malformed_argument_json_rejected() {
        let content = "# @meridian.argument:1 { not valid json\n";
        let err = parse_header(content).unwrap_err();
        assert!(
            matches!(err, HeaderError::InvalidArgumentJson { line: 1, .. }),
            "expected InvalidArgumentJson at line 1, got: {err:?}"
        );
    }

    // ---- mode --------------------------------------------------------------

    #[test]
    fn mode_defaults_to_compact_when_absent() {
        let content = "# @meridian.title Demo\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.mode, ScriptMode::Compact);
    }

    #[test]
    fn mode_inline_parsed() {
        let content = "# @meridian.title Demo\n# @meridian.mode inline\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.mode, ScriptMode::Inline);
    }

    #[test]
    fn mode_silent_parsed() {
        let content = "# @meridian.mode silent\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.mode, ScriptMode::Silent);
    }

    #[test]
    fn mode_full_output_parsed() {
        let content = "# @meridian.mode fullOutput\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.mode, ScriptMode::FullOutput);
    }

    #[test]
    fn mode_compact_parsed_explicit() {
        let content = "# @meridian.mode compact\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.mode, ScriptMode::Compact);
    }

    #[test]
    fn mode_unknown_value_rejected() {
        let content = "# @meridian.mode galaxy\n";
        let err = parse_header(content).unwrap_err();
        assert!(
            matches!(err, HeaderError::InvalidMode { .. }),
            "expected InvalidMode for unknown mode value, got: {err:?}"
        );
    }

    // ---- refreshTime -------------------------------------------------------

    #[test]
    fn refresh_time_absent_is_none() {
        let content = "# @meridian.title Demo\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.refresh_time_seconds, None);
        assert!(!result.refresh_time_clamped);
    }

    #[test]
    fn refresh_time_seconds_parsed() {
        let content = "# @meridian.refreshTime 30s\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.refresh_time_seconds, Some(30));
        assert!(!result.refresh_time_clamped);
    }

    #[test]
    fn refresh_time_minutes_parsed() {
        let content = "# @meridian.refreshTime 5m\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.refresh_time_seconds, Some(300));
    }

    #[test]
    fn refresh_time_hours_parsed() {
        let content = "# @meridian.refreshTime 2h\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.refresh_time_seconds, Some(7200));
    }

    #[test]
    fn refresh_time_days_parsed() {
        let content = "# @meridian.refreshTime 1d\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.refresh_time_seconds, Some(86400));
    }

    #[test]
    fn refresh_time_clamped_to_ten_seconds_floor() {
        let content = "# @meridian.refreshTime 5s\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.refresh_time_seconds, Some(10));
        assert!(
            result.refresh_time_clamped,
            "values below 10s must set refresh_time_clamped=true so the TS layer can surface a diagnostic"
        );
    }

    #[test]
    fn refresh_time_clamp_floor_inclusive_at_ten() {
        let content = "# @meridian.refreshTime 10s\n";
        let result = parse_header(content).unwrap();
        assert_eq!(result.refresh_time_seconds, Some(10));
        assert!(
            !result.refresh_time_clamped,
            "10s is the minimum legal value; must NOT report as clamped"
        );
    }

    #[test]
    fn refresh_time_invalid_unit_rejected() {
        let content = "# @meridian.refreshTime 5y\n";
        let err = parse_header(content).unwrap_err();
        assert!(
            matches!(err, HeaderError::InvalidRefreshTime { .. }),
            "expected InvalidRefreshTime for unsupported unit, got: {err:?}"
        );
    }

    #[test]
    fn refresh_time_invalid_number_rejected() {
        let content = "# @meridian.refreshTime abcs\n";
        let err = parse_header(content).unwrap_err();
        assert!(matches!(err, HeaderError::InvalidRefreshTime { .. }));
    }

    #[test]
    fn refresh_time_missing_unit_rejected() {
        let content = "# @meridian.refreshTime 30\n";
        let err = parse_header(content).unwrap_err();
        assert!(matches!(err, HeaderError::InvalidRefreshTime { .. }));
    }

    #[test]
    fn parses_raycast_headers_and_terminal_mode() {
        let content = concat!(
            "#!/usr/bin/env node\n",
            "// @raycast.schemaVersion 1\n",
            "// @raycast.title Deploy Preview\n",
            "// @raycast.mode terminal\n",
            "// @raycast.packageName Developer Tools\n",
            "// @raycast.currentDirectoryPath ~/Projects\n",
            "// @raycast.needsConfirmation true\n",
            "// @raycast.argument1 { \"type\": \"text\", \"placeholder\": \"Branch Name\", \"optional\": true }\n",
        );
        let result = parse_header(content).unwrap();
        assert_eq!(result.title.as_deref(), Some("Deploy Preview"));
        assert_eq!(result.mode, ScriptMode::Terminal);
        assert_eq!(result.package_name.as_deref(), Some("Developer Tools"));
        assert_eq!(result.current_directory_path.as_deref(), Some("~/Projects"));
        assert!(result.needs_confirmation);
        assert_eq!(result.arguments.len(), 1);
        assert_eq!(result.arguments[0].name, "branch_name");
        assert_eq!(
            result.arguments[0].placeholder.as_deref(),
            Some("Branch Name")
        );
        assert_eq!(result.arguments[0].required, Some(false));
    }
}
