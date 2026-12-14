import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../lib/ipc/commands', () => ({
  scriptsRunInlineCommand: vi.fn(async () => ({
    stdout: 'branch main',
    stderr: '',
    exitCode: 0,
    durationMs: 12,
    timedOut: false,
  })),
  scriptsRunInTerminal: vi.fn(async () => {}),
  scriptsRunScriptInTerminal: vi.fn(async () => {}),
  hideWindow: vi.fn(async () => {}),
}));

vi.mock('../../services/settings/settingsService.svelte', () => ({
  settingsService: {
    currentSettings: {
      scripts: {
        notifyOnSuccess: true,
        keepSuccessfulInLauncher: true,
        preferredTerminal: 'ghostty',
        enableInlineShellRunner: true,
        inlineShellPrefix: '>',
      },
    },
  },
}));

vi.mock('../../services/extension/viewManager.svelte', () => ({
  viewManager: {
    navigateToView: vi.fn(),
    activeViewPrimaryActionLabel: null,
  },
}));

vi.mock('../../services/feedback/feedbackService.svelte', () => ({
  feedbackService: { report: vi.fn(async () => {}), showHUD: vi.fn(async () => {}) },
}));

vi.mock('tauri-plugin-clipboard-x-api', () => ({
  writeText: vi.fn(async () => {}),
}));

import {
  executeInlineShellRow,
  getInlineShellRowActions,
  getInlineShellSearchRows,
  parseInlineShellQuery,
  SCRIPT_OUTPUT_VIEW,
} from './inlineShellProvider';
import { scriptsRunInTerminal, scriptsRunInlineCommand, hideWindow } from '../../lib/ipc/commands';
import { viewManager } from '../../services/extension/viewManager.svelte';
import { settingsService } from '../../services/settings/settingsService.svelte';
import { scriptOutputState } from './scriptOutputState.svelte';

beforeEach(() => {
  vi.clearAllMocks();
  settingsService.currentSettings.scripts = {
    notifyOnSuccess: true,
    keepSuccessfulInLauncher: true,
    preferredTerminal: 'ghostty',
    enableInlineShellRunner: true,
    inlineShellPrefix: '>',
  };
});

describe('parseInlineShellQuery', () => {
  it('parses commands prefixed with >', () => {
    expect(parseInlineShellQuery('> git status')).toBe('git status');
    expect(parseInlineShellQuery('  >ls -la  ')).toBe('ls -la');
  });

  it('returns null for normal search queries or bare prefix', () => {
    expect(parseInlineShellQuery('>   ')).toBeNull();
    expect(parseInlineShellQuery('terminal')).toBeNull();
  });
});

describe('inlineShellProvider', () => {
  it('emits a top search row with preferred terminal hint', () => {
    const rows = getInlineShellSearchRows('> echo hi');
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('Run "echo hi"');
    expect(rows[0].subtitle).toContain('ghostty');
    expect(rows[0].priority).toBe('top');
  });

  it('returns no rows when inline shell runner is disabled', () => {
    settingsService.currentSettings.scripts.enableInlineShellRunner = false;
    expect(getInlineShellSearchRows('> echo hi')).toEqual([]);
  });

  it('executes inline command and navigates to ScriptOutputView', async () => {
    await executeInlineShellRow('scripts_inline_shell_run', { command: 'git status' });
    expect(viewManager.navigateToView).toHaveBeenCalledWith(SCRIPT_OUTPUT_VIEW);
    expect(scriptsRunInlineCommand).toHaveBeenCalledWith('git status', undefined);
    expect(scriptOutputState.stdout).toBe('branch main');
    expect(scriptOutputState.exitCode).toBe(0);
  });

  it('exposes Run in Terminal action in Cmd+K menu using user preferred terminal', async () => {
    const actions = getInlineShellRowActions('scripts_inline_shell_run', { command: 'htop' });
    const termAction = actions.find((a) => a.id === 'scripts:run-in-terminal');
    expect(termAction).toBeDefined();
    expect(termAction!.label).toBe('Run in ghostty');
    await termAction!.execute();
    expect(scriptsRunInTerminal).toHaveBeenCalledWith('ghostty', 'htop');
    expect(hideWindow).toHaveBeenCalled();
  });
});
