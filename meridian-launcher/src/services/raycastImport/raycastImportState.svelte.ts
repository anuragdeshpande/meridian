import { raycastImportParse } from '../../lib/ipc/commands';
import { extractErrorMessage } from '../../lib/errors';
import { applyBundle } from './importApplier';
import type {
  RaycastImportBundle,
  RaycastImportSelection,
  RaycastImportSummary,
} from 'meridian-sdk/contracts';

export type ImportPhase = 'pick' | 'password' | 'preview' | 'importing' | 'done' | 'error';

/**
 * Wizard state for the Import from Raycast onboarding flow.
 */
export class RaycastImportState {
  phase = $state<ImportPhase>('pick');
  filePath = $state<string | null>(null);
  password = $state('');
  passwordError = $state(false);
  parsing = $state(false);
  bundle = $state<RaycastImportBundle | null>(null);
  selection = $state<RaycastImportSelection>({
    snippets: true,
    portals: true,
    shortcuts: true,
    aliases: true,
  });
  summary = $state<RaycastImportSummary | null>(null);
  parseError = $state<string | null>(null);
  errorMessage = $state<string | null>(null);

  reset(): void {
    this.phase = 'pick';
    this.filePath = null;
    this.password = '';
    this.passwordError = false;
    this.parsing = false;
    this.bundle = null;
    this.selection = { snippets: true, portals: true, shortcuts: true, aliases: true };
    this.summary = null;
    this.parseError = null;
    this.errorMessage = null;
  }

  async chooseFile(path: string): Promise<void> {
    this.filePath = path;
    this.password = '';
    this.passwordError = false;
    this.parseError = null;
    await this.#parse(undefined);
  }

  async submitPassword(): Promise<void> {
    if (!this.password) return;
    await this.#parse(this.password);
  }

  async #parse(password: string | undefined): Promise<void> {
    if (!this.filePath) return;
    this.parsing = true;
    this.parseError = null;
    try {
      const outcome = await raycastImportParse(this.filePath, password);
      switch (outcome.status) {
        case 'ok':
          this.bundle = outcome.bundle;
          this.phase = 'preview';
          break;
        case 'passwordRequired':
          this.phase = 'password';
          this.passwordError = false;
          break;
        case 'wrongPassword':
          this.phase = 'password';
          this.passwordError = true;
          break;
      }
    } catch (e) {
      this.phase = 'pick';
      this.bundle = null;
      this.parseError = extractErrorMessage(e);
    } finally {
      this.parsing = false;
    }
  }

  async runImport(): Promise<void> {
    if (!this.bundle) return;
    this.phase = 'importing';
    try {
      this.summary = await applyBundle(this.bundle, { ...this.selection });
      this.phase = 'done';
    } catch (e) {
      this.errorMessage = String(e);
      this.phase = 'error';
    }
  }

  backToPreview(): void {
    this.errorMessage = null;
    this.phase = 'preview';
  }
}
