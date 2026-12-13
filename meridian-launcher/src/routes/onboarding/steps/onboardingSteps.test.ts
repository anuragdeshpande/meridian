/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  transformCallback: vi.fn(() => 0),
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { invoke } from '@tauri-apps/api/core';
import PermissionsStep from './PermissionsStep.svelte';
import InteractivePreviewStep from './InteractivePreviewStep.svelte';
import PersonalizeStep from './PersonalizeStep.svelte';
import AiSetupStep from './AiSetupStep.svelte';
import { onboardingNav } from '../onboardingNav.svelte';
import { onboardingService } from '../../../services/onboarding/onboardingService.svelte';
import { settingsService } from '../../../services/settings/settingsService.svelte';

describe('PermissionsStep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('checks permissions without prompting on mount and requests only on click', async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === 'check_onboarding_permissions') {
        return {
          isMacos: true,
          accessibility: 'notGranted',
          filesAndFolders: 'notDetermined',
          calendar: 'notDetermined',
          reminders: 'notDetermined',
          screenRecording: 'notGranted',
        };
      }
      if (cmd === 'request_onboarding_permission') {
        return {
          isMacos: true,
          accessibility: 'notGranted',
          filesAndFolders: 'granted',
          calendar: 'notDetermined',
          reminders: 'notDetermined',
          screenRecording: 'notGranted',
        };
      }
      return undefined;
    });

    render(PermissionsStep);

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('check_onboarding_permissions', undefined);
    });
    expect(invoke).not.toHaveBeenCalledWith('request_onboarding_permission', expect.anything());

    const grantBtn = screen.getByRole('button', { name: 'Grant' });
    await fireEvent.click(grantBtn);

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('request_onboarding_permission', {
        kind: 'filesAndFolders',
      });
    });
  });
});

describe('InteractivePreviewStep', () => {
  it('runs Quit App via ⌘K action menu and switches tabs', async () => {
    render(InteractivePreviewStep);

    const actionsBtn = screen.getByRole('button', { name: /⌘K Actions/i });
    await fireEvent.click(actionsBtn);

    const quitBtn = screen.getByRole('button', { name: 'Quit App' });
    await fireEvent.click(quitBtn);

    expect(screen.getByText(/Sent graceful quit to 1Password/i)).toBeTruthy();

    await fireEvent.click(screen.getByRole('tab', { name: 'Quicklinks vs Portals' }));
    expect(screen.getByText('Live Search Portal')).toBeTruthy();

    await fireEvent.click(screen.getByRole('tab', { name: 'Clipboard & Math' }));
    expect(screen.getByText('123.33')).toBeTruthy();
  });
});

describe('PersonalizeStep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('detects existing Asyar install non-destructively and imports on click', async () => {
    const updateSpy = vi.spyOn(settingsService, 'updateSettings').mockResolvedValue(true);

    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === 'detect_existing_launchers') {
        return {
          asyar: {
            detected: true,
            appInstalled: true,
            dataDir: '/tmp/org.asyar',
            portalsCount: 4,
            aliasesCount: 2,
            extensionsCount: 1,
            scriptDirsCount: 0,
            hasSettings: true,
          },
          raycast: {
            detected: false,
            appInstalled: false,
            dataDir: null,
            extensionsCount: 0,
          },
        };
      }
      if (cmd === 'import_from_asyar') {
        return {
          portalsImported: 4,
          aliasesImported: 2,
          extensionsImported: 1,
          scriptDirsImported: 0,
          settingsImported: true,
        };
      }
      return undefined;
    });

    render(PersonalizeStep);

    await waitFor(() => {
      expect(screen.getByText('Asyar detected on this Mac')).toBeTruthy();
    });
    expect(invoke).not.toHaveBeenCalledWith('import_from_asyar', undefined);

    const importBtn = screen.getByRole('button', { name: 'Import from Asyar' });
    await fireEvent.click(importBtn);

    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('import_from_asyar', undefined);
    });

    // Toggle Scoped search (@ prefix)
    const toggles = screen.getAllByRole('checkbox');
    await fireEvent.click(toggles[0]);
    expect(updateSpy).toHaveBeenCalledWith('search', { enableScopedSearch: false });
  });
});

describe('AiSetupStep', () => {
  it('sets only a single Skip for now button via primaryLabel and disables secondary skip', () => {
    vi.mocked(invoke).mockResolvedValue({
      installed: false,
      path: null,
      version: null,
      error: null,
      account: null,
    });
    render(AiSetupStep);
    expect(onboardingNav.current.showSkip).toBe(false);
    expect(onboardingNav.current.primaryLabel).toBe('Skip for now');
  });
});

describe('PermissionsStep resume banner', () => {
  it('shows resumed-after-restart banner when resumedFromRelaunch is true', async () => {
    vi.mocked(invoke).mockResolvedValue({
      isMacos: true,
      accessibility: 'notGranted',
      filesAndFolders: 'notDetermined',
      calendar: 'notDetermined',
      reminders: 'notDetermined',
      screenRecording: 'notGranted',
    });
    onboardingService.state = {
      current: 'permissions',
      total: 7,
      position: 4,
      isMacos: true,
      resumedFromRelaunch: true,
    };

    render(PermissionsStep);

    await waitFor(() => {
      expect(screen.getByText('Resumed where you left off after restart')).toBeTruthy();
    });
    onboardingService.reset();
  });
});
