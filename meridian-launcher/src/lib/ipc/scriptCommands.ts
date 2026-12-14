// meridian-launcher/src/lib/ipc/scriptCommands.ts
// Tauri command wrappers, re-exported through ./commands (the barrel).
import { invokeSafe } from './invokeSafe';
import { bumpArgumentHintVersion } from '../launcher/argumentHintVersion.svelte';

// ── Scripts ───────────────────────────────────────────────────────────────────

export async function scriptsAddDirectory(path: string): Promise<void> {
  await invokeSafe('scripts_add_directory', { path });
}

export async function scriptsRemoveDirectory(path: string): Promise<void> {
  await invokeSafe('scripts_remove_directory', { path });
}

export async function scriptsListDirectories(): Promise<string[]> {
  return invokeSafe<string[]>('scripts_list_directories');
}

export async function scriptsPickDirectory(): Promise<string | null> {
  return invokeSafe<string | null>('scripts_pick_directory');
}

export async function scriptsRescan(): Promise<
  import('../../built-in-features/scripts/types').ScriptScanReport
> {
  return invokeSafe('scripts_rescan');
}

export async function scriptsMakeExecutable(path: string): Promise<void> {
  await invokeSafe('scripts_make_executable', { path });
}

/**
 * Per-tick payload emitted by the Rust inline-script scheduler over the
 * Tauri event `scripts:inline:tick`. The TS scriptsManager listens for
 * this and writes `subtitle` into `commandService.liveSubtitles` so the
 * row's subtitle refreshes in place.
 */
export interface InlineTickPayload {
  dynamicId: string;
  subtitle: string | null;
  error: string | null;
}

/**
 * One inline-mode script spec passed to `scriptsSetInlineScripts`. Mirrors
 * the Rust `InlineScriptSpec`.
 */
export interface InlineScriptSpec {
  dynamicId: string;
  absolutePath: string;
  refreshTimeSeconds: number;
}

/**
 * Outcome shape returned by `scriptsSetInlineScripts`. `capped` is the
 * overflow above the 10-script Raycast cap; `dropped` is the set of
 * dynamic ids whose tasks were aborted (file removed, mode changed away
 * from inline, or moved into the capped overflow).
 */
export interface SetInlineScriptsOutcome {
  accepted: string[];
  capped: string[];
  dropped: string[];
}

/**
 * Replace the active inline-mode tick set. Cap policy + diff is owned by
 * Rust; the TS side passes the full current list of inline specs on every
 * rescan and reads back what was actually scheduled.
 */
export async function scriptsSetInlineScripts(
  specs: InlineScriptSpec[],
): Promise<SetInlineScriptsOutcome> {
  return invokeSafe('scripts_set_inline_scripts', { specs });
}

export interface TerminalAppInfo {
  id: string;
  name: string;
  bundleId: string | null;
  installed: boolean;
}

export interface InlineCommandOutput {
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  timedOut: boolean;
}

export async function scriptsDetectTerminals(): Promise<TerminalAppInfo[]> {
  return invokeSafe<TerminalAppInfo[]>('scripts_detect_terminals');
}

export async function scriptsRunInTerminal(
  terminalId: string | undefined,
  command: string,
  workingDir?: string,
): Promise<void> {
  await invokeSafe('scripts_run_in_terminal', { terminalId, command, workingDir });
}

export async function scriptsRunScriptInTerminal(
  terminalId: string | undefined,
  scriptPath: string,
  args: string[] = [],
  workingDir?: string,
): Promise<void> {
  await invokeSafe('scripts_run_script_in_terminal', {
    terminalId,
    scriptPath,
    args,
    workingDir,
  });
}

export async function scriptsRunInlineCommand(
  command: string,
  workingDir?: string,
): Promise<InlineCommandOutput> {
  return invokeSafe<InlineCommandOutput>('scripts_run_inline_command', { command, workingDir });
}

export async function replaceDynamicCommandsBuiltin(
  extensionId: string,
  regs: import('meridian-sdk/contracts').DynamicCommandRegistration[],
): Promise<void> {
  await invokeSafe('replace_dynamic_commands_builtin', { extensionId, regs });
  bumpArgumentHintVersion();
}
