import { shellService } from '../shell/shellService.svelte';
import { feedbackService } from '../feedback/feedbackService.svelte';
import { settingsService } from '../settings/settingsService.svelte';
import { commandService } from '../extension/commandService.svelte';
import { viewManager } from '../extension/viewManager.svelte';
import type { BuiltinDispatchResult } from '../extension/builtinDynamicDispatchers';
import { scriptsRunInlineCommand, scriptsRunScriptInTerminal } from '../../lib/ipc/commands';
import { quoteShellToken, scriptOutputState } from './scriptOutputState.svelte';
import { SCRIPT_OUTPUT_VIEW } from './inlineShellProvider';
import { scriptsManager } from './scriptsManager.svelte';

const SCRIPTS_EXTENSION_ID = 'org.asyar.scripts';
const SCRIPT_COMMAND_OBJECT_PREFIX = 'cmd_scripts_dyn_';

export async function dispatchScriptCommand(
  dynamicId: string,
  args: Record<string, unknown> | undefined,
): Promise<void | BuiltinDispatchResult> {
  const script = scriptsManager.getScriptByDynamicId(dynamicId);
  if (!script) {
    feedbackService.report({
      kind: 'action_failed',
      severity: 'warning',
      retryable: false,
      source: 'frontend',
      context: { message: `script ${dynamicId} not found` },
    });
    return;
  }

  const maybeEnvelope =
    args &&
    typeof args === 'object' &&
    'arguments' in args &&
    typeof (args as { arguments?: unknown }).arguments === 'object' &&
    (args as { arguments?: unknown }).arguments !== null &&
    !Array.isArray((args as { arguments?: unknown }).arguments)
      ? (args as { arguments: Record<string, unknown> }).arguments
      : undefined;
  const argMap = maybeEnvelope ?? args ?? {};

  const argsArray = script.header.arguments.map((argSpec) => {
    const value = (argMap as Record<string, unknown>)[argSpec.name];
    return value !== undefined && value !== null ? String(value) : '';
  });

  const preferred = settingsService.currentSettings.scripts?.preferredTerminal;
  const terminalId = preferred && preferred !== 'auto' ? preferred : undefined;
  const workingDir = script.header.currentDirectoryPath?.trim() || undefined;

  if (script.header.mode === 'terminal') {
    try {
      await scriptsRunScriptInTerminal(terminalId, script.absolutePath, argsArray, workingDir);
    } catch (err) {
      await feedbackService.report({
        source: 'frontend',
        kind: 'action_failed',
        severity: 'error',
        retryable: false,
        context: { message: `Could not launch ${script.displayName} in terminal` },
        developerDetail: String(err),
      });
    }
    return;
  }

  if (script.header.mode === 'fullOutput') {
    viewManager.navigateToView(SCRIPT_OUTPUT_VIEW);
    void scriptOutputState.runScriptFullOutput({
      title: script.displayName,
      scriptPath: script.absolutePath,
      args: argsArray,
      workingDir,
    });
    return { type: 'view', viewPath: SCRIPT_OUTPUT_VIEW };
  }

  if (script.header.mode === 'inline') {
    const cmdLine = [quoteShellToken(script.absolutePath), ...argsArray.map(quoteShellToken)].join(
      ' ',
    );
    const objectId = SCRIPT_COMMAND_OBJECT_PREFIX + script.dynamicId;
    try {
      const result = await scriptsRunInlineCommand(cmdLine, workingDir);
      const firstLine =
        result.stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find((l) => l.length > 0) ?? null;
      const subtitle =
        result.exitCode === 0
          ? firstLine
          : `error (exit ${result.exitCode}): ${result.stderr.trim() || firstLine || 'failed'}`;
      commandService.liveSubtitles = {
        ...commandService.liveSubtitles,
        [objectId]: subtitle,
      };
    } catch (err) {
      commandService.liveSubtitles = {
        ...commandService.liveSubtitles,
        [objectId]: `error: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
    return { type: 'keep-open' };
  }

  const spawnId = crypto.randomUUID();
  const subjectId = `${SCRIPT_COMMAND_OBJECT_PREFIX}${dynamicId}`;
  const label = script.displayName;
  await shellService.spawn(
    SCRIPTS_EXTENSION_ID,
    script.absolutePath,
    argsArray,
    spawnId,
    undefined,
    subjectId,
    label,
    undefined,
    script.header.mode === 'silent',
  );
}
