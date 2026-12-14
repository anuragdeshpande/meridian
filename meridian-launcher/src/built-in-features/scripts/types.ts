import type { CommandArgument } from 'meridian-sdk/contracts';

/**
 * Execution mode declared by `# @meridian.mode <value>` or `# @raycast.mode <value>`.
 * Mirrors Raycast's `mode` directive. `compact` is the default when absent.
 */
export type ScriptMode = 'silent' | 'compact' | 'fullOutput' | 'inline' | 'terminal';

export interface ParsedScriptHeader {
  title: string | null;
  icon: string | null;
  arguments: CommandArgument[];
  /** From `@meridian.requireAnyOf` / `@raycast.requireAnyOf`, already validated by the Rust parser. */
  requireAnyOf?: string[];
  mode: ScriptMode;
  /** Already clamped to the 10s floor by the Rust parser. */
  refreshTimeSeconds: number | null;
  /** True iff the declared refreshTime was below 10s and got clamped. */
  refreshTimeClamped: boolean;
  packageName?: string | null;
  currentDirectoryPath?: string | null;
  needsConfirmation?: boolean;
}

export interface ScannedScript {
  absolutePath: string;
  directoryPath: string;
  fileName: string;
  displayName: string;
  dynamicId: string;
  header: ParsedScriptHeader;
  executable: boolean;
}

export type ScriptScanIssueReason =
  | 'directoryUnreadable'
  | 'metadataUnreadable'
  | 'pathUnavailable'
  | 'notExecutable'
  | 'contentUnreadable'
  | 'invalidHeader';

export type ScriptScanIssueFix = 'makeExecutable';

export interface ScriptScanIssue {
  absolutePath: string;
  directoryPath: string;
  fileName: string;
  reason: ScriptScanIssueReason;
  message: string;
  fix: ScriptScanIssueFix | null;
}

export interface ScriptScanReport {
  scripts: ScannedScript[];
  issues: ScriptScanIssue[];
}
