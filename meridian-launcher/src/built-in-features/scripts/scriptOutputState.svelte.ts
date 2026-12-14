import {
  scriptsRunInlineCommand,
  scriptsRunInTerminal,
  scriptsRunScriptInTerminal,
} from '../../lib/ipc/commands';
import { settingsService } from '../../services/settings/settingsService.svelte';
import { feedbackService } from '../../services/feedback/feedbackService.svelte';
import { writeText } from 'tauri-plugin-clipboard-x-api';

export type ScriptOutputKind = 'inlineShell' | 'fullOutput';
export type ScriptOutputStatus = 'idle' | 'running' | 'success' | 'error' | 'timedOut';

// Strip ANSI/VT CSI escape sequences so terminal color codes don't clutter monospace output.
const ESC = String.fromCharCode(0x1b);
const ANSI_ESCAPE_RE = new RegExp(`${ESC}\\[[0-9;?]*[ -/]*[@-~]`, 'g');

export function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE_RE, '');
}

export function quoteShellToken(value: string): string {
  return `'${value.replace(/'/g, "'\"'\"'")}'`;
}

export interface RunFullOutputOptions {
  title: string;
  scriptPath: string;
  args: string[];
  workingDir?: string | null;
}

class ScriptOutputStateClass {
  kind = $state<ScriptOutputKind>('inlineShell');
  title = $state<string>('');
  commandDisplay = $state<string>('');
  status = $state<ScriptOutputStatus>('idle');
  stdout = $state<string>('');
  stderr = $state<string>('');
  exitCode = $state<number | null>(null);
  durationMs = $state<number | null>(null);
  errorMessage = $state<string | null>(null);

  private activeRunSeq = 0;
  private lastWorkingDir: string | undefined;
  private lastAdHocCommand: string | null = null;
  private lastScriptOpts: RunFullOutputOptions | null = null;

  get hasOutput(): boolean {
    return this.stdout.length > 0 || this.stderr.length > 0;
  }

  get combinedOutput(): string {
    if (this.stdout && this.stderr) {
      return `${this.stdout.trimEnd()}\n\n--- stderr ---\n${this.stderr.trimEnd()}`;
    }
    return this.stdout || this.stderr;
  }

  get preferredTerminal(): string | undefined {
    const t = settingsService.currentSettings.scripts?.preferredTerminal;
    return t && t !== 'auto' ? t : undefined;
  }

  async runAdHoc(command: string, workingDir?: string): Promise<void> {
    const trimmed = command.trim();
    if (!trimmed) return;
    this.kind = 'inlineShell';
    this.title = trimmed;
    this.commandDisplay = trimmed;
    this.lastAdHocCommand = trimmed;
    this.lastScriptOpts = null;
    this.lastWorkingDir = workingDir;
    await this.executeInline(trimmed, workingDir);
  }

  async runScriptFullOutput(opts: RunFullOutputOptions): Promise<void> {
    const cmdLine = [quoteShellToken(opts.scriptPath), ...opts.args.map(quoteShellToken)].join(' ');
    const workingDir = opts.workingDir?.trim() || undefined;
    this.kind = 'fullOutput';
    this.title = opts.title;
    this.commandDisplay = cmdLine;
    this.lastAdHocCommand = null;
    this.lastScriptOpts = opts;
    this.lastWorkingDir = workingDir;
    await this.executeInline(cmdLine, workingDir);
  }

  async rerun(): Promise<void> {
    if (this.kind === 'inlineShell' && this.lastAdHocCommand) {
      await this.runAdHoc(this.lastAdHocCommand, this.lastWorkingDir);
    } else if (this.kind === 'fullOutput' && this.lastScriptOpts) {
      await this.runScriptFullOutput(this.lastScriptOpts);
    }
  }

  async openInTerminal(): Promise<void> {
    try {
      if (this.kind === 'fullOutput' && this.lastScriptOpts) {
        await scriptsRunScriptInTerminal(
          this.preferredTerminal,
          this.lastScriptOpts.scriptPath,
          this.lastScriptOpts.args,
          this.lastWorkingDir,
        );
      } else if (this.lastAdHocCommand) {
        await scriptsRunInTerminal(
          this.preferredTerminal,
          this.lastAdHocCommand,
          this.lastWorkingDir,
        );
      }
    } catch (err) {
      await feedbackService.report({
        source: 'frontend',
        kind: 'action_failed',
        severity: 'error',
        retryable: false,
        context: { message: 'Could not open command in terminal' },
        developerDetail: String(err),
      });
    }
  }

  async copyOutput(): Promise<void> {
    const text = this.combinedOutput;
    if (!text) return;
    await writeText(text);
    await feedbackService.showHUD('Copied output to clipboard');
  }

  private async executeInline(commandLine: string, workingDir?: string): Promise<void> {
    const seq = ++this.activeRunSeq;
    this.status = 'running';
    this.stdout = '';
    this.stderr = '';
    this.exitCode = null;
    this.durationMs = null;
    this.errorMessage = null;

    try {
      const result = await scriptsRunInlineCommand(commandLine, workingDir);
      if (seq !== this.activeRunSeq) return;
      this.stdout = stripAnsi(result.stdout);
      this.stderr = stripAnsi(result.stderr);
      this.exitCode = result.exitCode;
      this.durationMs = result.durationMs;
      if (result.timedOut) {
        this.status = 'timedOut';
      } else if (result.exitCode === 0) {
        this.status = 'success';
      } else {
        this.status = 'error';
      }
    } catch (err) {
      if (seq !== this.activeRunSeq) return;
      this.status = 'error';
      this.errorMessage = err instanceof Error ? err.message : String(err);
    }
  }
}

export const scriptOutputState = new ScriptOutputStateClass();
