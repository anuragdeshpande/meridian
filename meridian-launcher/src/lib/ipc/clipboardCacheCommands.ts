import { invokeSafe, invokeSafeVoid } from './invokeSafe';

/**
 * Moves the clipboard plugin's freshly written PNG into this history item's
 * own slot under `$APPDATA/clipboard_cache/` and resolves to the new path.
 *
 * `null` when the move failed — the caller keeps the plugin's original path,
 * which stays readable, so the preview still works.
 *
 * Rust-side because the webview's fs capability grants no write, copy,
 * rename, or remove anywhere; widening it for one internal file move would
 * hand the webview a general write primitive in the app data directory.
 */
export async function clipboardAdoptImage(id: string, sourcePath: string): Promise<string> {
  return invokeSafe<string>('clipboard_adopt_image', { id, sourcePath });
}

/**
 * Deletes a cached image when its history row goes away. Rust ignores paths
 * outside `clipboard_cache/` — legacy rows still point into the plugin's
 * content-addressed directory, where duplicate copies share one file.
 */
export async function clipboardForgetImage(path: string): Promise<boolean> {
  return invokeSafeVoid('clipboard_forget_image', { path }, { silent: true });
}

/**
 * Writes an image file to the native macOS pasteboard with both PNG and TIFF
 * representations on the main thread and records its `changeCount`. Returns
 * `false` off macOS or when the native command is unavailable so callers can
 * fall back to `tauri-plugin-clipboard-x`.
 */
export async function clipboardWriteImage(path: string): Promise<boolean> {
  try {
    return Boolean(await invokeSafe<boolean>('clipboard_write_image', { path }, { silent: true }));
  } catch {
    return false;
  }
}

/**
 * Writes file paths to the native macOS pasteboard as `NSURL` objects and
 * records the resulting `changeCount`. Returns `false` off macOS or when the
 * native command is unavailable.
 */
export async function clipboardWriteFiles(paths: string[]): Promise<boolean> {
  try {
    return Boolean(await invokeSafe<boolean>('clipboard_write_files', { paths }, { silent: true }));
  } catch {
    return false;
  }
}

/**
 * Records the current macOS pasteboard `changeCount` immediately after a
 * Meridian-initiated clipboard write so the watcher suppresses self-capture.
 */
export async function clipboardMarkSelfWrite(): Promise<boolean> {
  try {
    return await invokeSafeVoid('clipboard_mark_self_write', undefined, { silent: true });
  } catch {
    return false;
  }
}

/**
 * Consumes the pending Meridian self-write marker if the current pasteboard
 * `changeCount` still matches what Meridian wrote.
 */
export async function clipboardConsumeSelfWrite(): Promise<boolean> {
  try {
    return Boolean(
      await invokeSafe<boolean>('clipboard_consume_self_write', undefined, { silent: true }),
    );
  } catch {
    return false;
  }
}
