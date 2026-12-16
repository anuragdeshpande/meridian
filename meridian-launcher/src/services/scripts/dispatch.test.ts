import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../shell/shellService.svelte', () => ({
  shellService: { spawn: vi.fn(async () => ({ streaming: true })) },
}));

vi.mock('../feedback/feedbackService.svelte', () => ({
  feedbackService: { report: vi.fn(async () => {}) },
}));

vi.mock('./scriptsManager.svelte', () => ({
  scriptsManager: {
    getScriptByDynamicId: vi.fn(),
  },
}));

vi.mock('../../lib/ipc/commands', () => ({
  scriptsRunInlineCommand: vi.fn(async () => ({
    stdout: 'v1.2.3\n',
    stderr: '',
    exitCode: 0,
    durationMs: 10,
    timedOut: false,
  })),
  scriptsRunScriptInTerminal: vi.fn(async () => {}),
}));

vi.mock('../settings/settingsService.svelte', () => ({
  settingsService: {
    currentSettings: {
      scripts: { preferredTerminal: 'iterm' },
    },
  },
}));

vi.mock('../extension/commandService.svelte', () => ({
  commandService: {
    liveSubtitles: {},
  },
}));

vi.mock('../extension/viewManager.svelte', () => ({
  viewManager: {
    navigateToView: vi.fn(),
  },
}));

import { dispatchScriptCommand } from './dispatch';
import { shellService } from '../shell/shellService.svelte';
import { feedbackService } from '../feedback/feedbackService.svelte';
import { scriptsManager } from './scriptsManager.svelte';
import { scriptsRunInlineCommand, scriptsRunScriptInTerminal } from '../../lib/ipc/commands';
import { commandService } from '../extension/commandService.svelte';
import { viewManager } from '../extension/viewManager.svelte';
import type { ScannedScript } from './types';

const mockScript: ScannedScript = {
  absolutePath: '/foo/bar.sh',
  directoryPath: '/foo',
  fileName: 'bar.sh',
  displayName: 'My Script',
  dynamicId: 'dyn123',
  header: {
    title: 'My Script',
    icon: null,
    arguments: [],
    mode: 'compact',
    refreshTimeSeconds: null,
    refreshTimeClamped: false,
  },
  executable: true,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('dispatchScriptCommand', () => {
  it('dispatch_with_known_id_calls_shell_spawn', async () => {
    vi.mocked(scriptsManager.getScriptByDynamicId).mockReturnValue(mockScript);

    await dispatchScriptCommand('dyn123', undefined);

    expect(shellService.spawn).toHaveBeenCalledWith(
      'org.asyar.scripts',
      '/foo/bar.sh',
      [],
      expect.any(String),
      undefined,
      'cmd_scripts_dyn_dyn123',
      'My Script',
      undefined,
      false,
    );
    expect(feedbackService.report).not.toHaveBeenCalled();
  });

  it('dispatch_passes_script_title_as_run_label', async () => {
    vi.mocked(scriptsManager.getScriptByDynamicId).mockReturnValue(mockScript);

    await dispatchScriptCommand('dyn123', undefined);

    const call = vi.mocked(shellService.spawn).mock.calls[0];
    // 7th positional arg is the display name used as the run label.
    expect(call[6]).toBe('My Script');
  });

  it('dispatch_falls_back_to_filename_when_script_has_no_title', async () => {
    const scriptNoTitle: ScannedScript = {
      ...mockScript,
      absolutePath: '/Users/me/scripts/sync-hosts.sh',
      directoryPath: '/Users/me/scripts',
      fileName: 'sync-hosts.sh',
      displayName: 'sync-hosts',
      header: { ...mockScript.header, title: null },
    };
    vi.mocked(scriptsManager.getScriptByDynamicId).mockReturnValue(scriptNoTitle);

    await dispatchScriptCommand('dyn123', undefined);

    const call = vi.mocked(shellService.spawn).mock.calls[0];
    expect(call[6]).toBe('sync-hosts');
  });

  it('dispatch_passes_subjectId_matching_dynamic_command_object_id', async () => {
    vi.mocked(scriptsManager.getScriptByDynamicId).mockReturnValue(mockScript);

    await dispatchScriptCommand('dyn123', undefined);

    // Per the dynamic-commands convention, the script's command object_id is
    // `cmd_scripts_dyn_<dynamicId>`. The launcher list joins script rows to
    // their runs by checking `run.subjectId === item.object_id`, so the
    // subjectId we tag the run with MUST equal that exact string.
    const call = vi.mocked(shellService.spawn).mock.calls[0];
    expect(call[5]).toBe('cmd_scripts_dyn_dyn123');
  });

  it('dispatch_with_unknown_id_reports_diagnostic', async () => {
    vi.mocked(scriptsManager.getScriptByDynamicId).mockReturnValue(undefined);

    await dispatchScriptCommand('ghost', undefined);

    expect(feedbackService.report).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'action_failed' }),
    );
    expect(shellService.spawn).not.toHaveBeenCalled();
  });

  it('dispatch_with_args_passes_them_in_declared_order', async () => {
    const scriptWithArgs: ScannedScript = {
      ...mockScript,
      header: {
        ...mockScript.header,
        arguments: [
          { name: 'name', type: 'text', placeholder: undefined, required: false },
          { name: 'count', type: 'text', placeholder: undefined, required: false },
        ],
      },
    };
    vi.mocked(scriptsManager.getScriptByDynamicId).mockReturnValue(scriptWithArgs);

    await dispatchScriptCommand('dyn123', { name: 'alice', count: 3 });

    expect(shellService.spawn).toHaveBeenCalledWith(
      'org.asyar.scripts',
      '/foo/bar.sh',
      ['alice', '3'],
      expect.any(String),
      undefined,
      'cmd_scripts_dyn_dyn123',
      'My Script',
      undefined,
      false,
    );
  });

  it('dispatch_resolves_args_under_arguments_key_envelope', async () => {
    const scriptWithArgs: ScannedScript = {
      ...mockScript,
      header: {
        ...mockScript.header,
        arguments: [
          { name: 'name', type: 'text', placeholder: undefined, required: false },
          { name: 'count', type: 'text', placeholder: undefined, required: false },
        ],
      },
    };
    vi.mocked(scriptsManager.getScriptByDynamicId).mockReturnValue(scriptWithArgs);

    await dispatchScriptCommand('dyn123', { arguments: { name: 'alice', count: 3 } } as any);

    expect(shellService.spawn).toHaveBeenCalledWith(
      'org.asyar.scripts',
      '/foo/bar.sh',
      ['alice', '3'],
      expect.any(String),
      undefined,
      'cmd_scripts_dyn_dyn123',
      'My Script',
      undefined,
      false,
    );
  });

  it('dispatch_passes_quietSuccess_true_for_silent_mode_scripts', async () => {
    vi.mocked(scriptsManager.getScriptByDynamicId).mockReturnValue({
      ...mockScript,
      header: { ...mockScript.header, mode: 'silent' },
    });

    await dispatchScriptCommand('dyn123', undefined);

    const call = vi.mocked(shellService.spawn).mock.calls[0];
    expect(call[8]).toBe(true);
  });

  it('dispatch_launches_terminal_mode_scripts_in_preferred_terminal', async () => {
    vi.mocked(scriptsManager.getScriptByDynamicId).mockReturnValue({
      ...mockScript,
      header: { ...mockScript.header, mode: 'terminal', currentDirectoryPath: '~/Projects' },
    });

    await dispatchScriptCommand('dyn123', undefined);

    expect(scriptsRunScriptInTerminal).toHaveBeenCalledWith(
      'iterm',
      '/foo/bar.sh',
      [],
      '~/Projects',
    );
    expect(shellService.spawn).not.toHaveBeenCalled();
  });

  it('dispatch_navigates_to_output_view_for_fullOutput_scripts', async () => {
    vi.mocked(scriptsManager.getScriptByDynamicId).mockReturnValue({
      ...mockScript,
      header: { ...mockScript.header, mode: 'fullOutput' },
    });

    const res = await dispatchScriptCommand('dyn123', undefined);

    expect(res).toEqual({ type: 'view', viewPath: 'widgets/ScriptOutputView' });
    expect(viewManager.navigateToView).toHaveBeenCalledWith('widgets/ScriptOutputView');
    expect(shellService.spawn).not.toHaveBeenCalled();
  });

  it('dispatch_updates_liveSubtitles_for_inline_mode_scripts', async () => {
    vi.mocked(scriptsManager.getScriptByDynamicId).mockReturnValue({
      ...mockScript,
      header: { ...mockScript.header, mode: 'inline' },
    });

    const res = await dispatchScriptCommand('dyn123', undefined);

    expect(res).toEqual({ type: 'keep-open' });
    expect(scriptsRunInlineCommand).toHaveBeenCalled();
    expect(commandService.liveSubtitles['cmd_scripts_dyn_dyn123']).toBe('v1.2.3');
  });

  it('dispatch_preserves_flat_argument_named_arguments', async () => {
    const scriptWithArgumentsParam: ScannedScript = {
      ...mockScript,
      header: {
        ...mockScript.header,
        arguments: [{ name: 'arguments', type: 'text', placeholder: undefined, required: false }],
      },
    };
    vi.mocked(scriptsManager.getScriptByDynamicId).mockReturnValue(scriptWithArgumentsParam);

    await dispatchScriptCommand('dyn123', { arguments: 'hello' });

    expect(shellService.spawn).toHaveBeenCalledWith(
      'org.asyar.scripts',
      '/foo/bar.sh',
      ['hello'],
      expect.any(String),
      undefined,
      'cmd_scripts_dyn_dyn123',
      'My Script',
      undefined,
      false,
    );
  });
});
