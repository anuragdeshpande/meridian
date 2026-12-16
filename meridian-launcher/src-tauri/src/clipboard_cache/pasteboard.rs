//! Native macOS pasteboard image/file writers and self-write suppression.
//!
//! `tauri-plugin-clipboard-x` delegates macOS writes to `clipboard-rs`, whose
//! image writer re-encodes PNGs and writes only `public.png` (without
//! `public.tiff` / `NSImage`), causing Electron/Chromium apps such as Microsoft
//! Teams to reject pasted images, and whose file writer emits an empty
//! `writeObjects(&[])` array after `NSFilenamesPboardType`. Every write through
//! that plugin also lacks `NSPasteboard.changeCount` tracking, causing the
//! clipboard watcher to re-capture Meridian's own paste as a duplicate entry.
//!
//! This module prepares valid PNG bytes off the main thread, writes both
//! `public.png` and `public.tiff` (for images) or `NSURL` file objects (for
//! files) on the macOS main thread, and records the resulting pasteboard
//! `changeCount` so the watcher ignores Meridian's own writes once.

use std::io::Cursor;
use std::path::Path;
use std::sync::atomic::{AtomicI64, Ordering};

const MAX_IMAGE_WRITE_BYTES: u64 = 64 * 1024 * 1024;
const PNG_MAGIC: &[u8; 8] = b"\x89PNG\r\n\x1a\n";

/// Tracks the `NSPasteboard.changeCount` produced by Meridian's own writes so
/// the next clipboard-change notification with that exact count is suppressed.
pub struct SelfWriteTracker(AtomicI64);

impl SelfWriteTracker {
    /// Sentinel value indicating no pending self-write is recorded.
    const EMPTY: i64 = i64::MIN;

    /// Creates an empty tracker with no recorded self-write.
    pub const fn new() -> Self {
        Self(AtomicI64::new(Self::EMPTY))
    }

    /// Records the pasteboard `changeCount` immediately after a Meridian write.
    pub fn record(&self, change_count: i64) {
        self.0.store(change_count, Ordering::Release);
    }

    /// Consumes the recorded change count and returns `true` only if
    /// `current_count` still equals the recorded Meridian write count.
    pub fn consume_if_matches(&self, current_count: i64) -> bool {
        let recorded = self.0.swap(Self::EMPTY, Ordering::AcqRel);
        recorded != Self::EMPTY && recorded == current_count
    }
}

impl Default for SelfWriteTracker {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(target_os = "macos")]
static SELF_WRITE_TRACKER: SelfWriteTracker = SelfWriteTracker::new();

/// Loads an image file bounded to 64 MiB and returns PNG bytes.
///
/// Valid PNG files are returned byte-for-byte without re-encoding so color
/// profiles and SHA-256 content hashes remain identical. Other supported formats
/// are decoded via `image` and encoded to PNG.
pub fn prepare_png_bytes(path: &Path) -> Result<Vec<u8>, String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("stat {}: {e}", path.display()))?;
    if !meta.is_file() {
        return Err(format!("not a regular file: {}", path.display()));
    }
    if meta.len() > MAX_IMAGE_WRITE_BYTES {
        return Err(format!(
            "image exceeds {} MiB limit: {}",
            MAX_IMAGE_WRITE_BYTES / (1024 * 1024),
            path.display()
        ));
    }

    let bytes = std::fs::read(path).map_err(|e| format!("read {}: {e}", path.display()))?;
    if bytes.len() as u64 > MAX_IMAGE_WRITE_BYTES {
        return Err(format!(
            "image exceeds {} MiB limit: {}",
            MAX_IMAGE_WRITE_BYTES / (1024 * 1024),
            path.display()
        ));
    }

    let decoded =
        image::load_from_memory(&bytes).map_err(|e| format!("decode {}: {e}", path.display()))?;
    if bytes.starts_with(PNG_MAGIC) {
        return Ok(bytes);
    }

    let mut encoded = Vec::new();
    decoded
        .write_to(&mut Cursor::new(&mut encoded), image::ImageFormat::Png)
        .map_err(|e| format!("encode png {}: {e}", path.display()))?;
    Ok(encoded)
}

#[cfg(target_os = "macos")]
async fn run_on_main<R, T, F>(app: &tauri::AppHandle<R>, f: F) -> Result<T, String>
where
    R: tauri::Runtime,
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(f());
    })
    .map_err(|e| format!("dispatch main thread: {e}"))?;
    rx.await
        .map_err(|_| "main thread pasteboard task dropped".to_string())?
}

#[cfg(target_os = "macos")]
unsafe fn write_pasteboard_objects<T>(
    pb: &objc2_app_kit::NSPasteboard,
    objects: &[objc2::rc::Retained<T>],
) -> bool
where
    T: objc2::Message + objc2::mutability::IsIdCloneable,
{
    let ns_array = objc2_foundation::NSArray::from_id_slice(objects);
    let protocol_items: &objc2_foundation::NSArray<
        objc2::runtime::ProtocolObject<dyn objc2_app_kit::NSPasteboardWriting>,
    > = std::mem::transmute(&*ns_array);
    pb.writeObjects(protocol_items)
}

/// Writes `path` to the macOS general pasteboard with both `public.png` and
/// `public.tiff` representations on the main thread, recording the resulting
/// `changeCount`. Returns `Ok(false)` off macOS so callers fall back cleanly.
pub async fn write_image_native<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    path: &Path,
) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        let png_bytes = prepare_png_bytes(path)?;
        run_on_main(app, move || {
            use objc2::rc::autoreleasepool;
            use objc2::ClassType;
            use objc2_app_kit::{
                NSImage, NSPasteboard, NSPasteboardItem, NSPasteboardTypePNG, NSPasteboardTypeTIFF,
            };
            use objc2_foundation::NSData;

            unsafe {
                autoreleasepool(|_| {
                    let pb = NSPasteboard::generalPasteboard();
                    pb.clearContents();

                    let png_data = NSData::from_vec(png_bytes);
                    let item = NSPasteboardItem::new();
                    if !item.setData_forType(&png_data, NSPasteboardTypePNG) {
                        return Err("NSPasteboardItem::setData_forType(PNG) failed".to_string());
                    }
                    if let Some(ns_image) = NSImage::initWithData(NSImage::alloc(), &png_data) {
                        if let Some(tiff_data) = ns_image.TIFFRepresentation() {
                            let _ = item.setData_forType(&tiff_data, NSPasteboardTypeTIFF);
                        }
                    }

                    if !write_pasteboard_objects(&pb, &[item]) {
                        return Err("NSPasteboard::writeObjects(image) failed".to_string());
                    }
                    SELF_WRITE_TRACKER.record(pb.changeCount() as i64);
                    Ok(true)
                })
            }
        })
        .await
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, path);
        Ok(false)
    }
}

/// Writes `paths` to the macOS general pasteboard as `NSURL` file objects on
/// the main thread, recording the resulting `changeCount`. Returns `Ok(false)`
/// off macOS so callers fall back cleanly.
pub async fn write_files_native<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    paths: Vec<String>,
) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        let filtered: Vec<String> = paths.into_iter().filter(|p| !p.is_empty()).collect();
        if filtered.is_empty() {
            return Err("Cannot write empty file list to clipboard".to_string());
        }
        run_on_main(app, move || {
            use objc2::rc::autoreleasepool;
            use objc2_app_kit::NSPasteboard;
            use objc2_foundation::{NSString, NSURL};

            unsafe {
                autoreleasepool(|_| {
                    let pb = NSPasteboard::generalPasteboard();
                    pb.clearContents();

                    let urls: Vec<_> = filtered
                        .iter()
                        .map(|p| NSURL::fileURLWithPath(&NSString::from_str(p)))
                        .collect();
                    if !write_pasteboard_objects(&pb, &urls) {
                        return Err("NSPasteboard::writeObjects(files) failed".to_string());
                    }
                    SELF_WRITE_TRACKER.record(pb.changeCount() as i64);
                    Ok(true)
                })
            }
        })
        .await
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, paths);
        Ok(false)
    }
}

/// Records the current macOS pasteboard `changeCount` as a Meridian write.
/// No-op off macOS.
pub async fn mark_self_write<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        run_on_main(app, || unsafe {
            let count = objc2_app_kit::NSPasteboard::generalPasteboard().changeCount() as i64;
            SELF_WRITE_TRACKER.record(count);
            Ok(())
        })
        .await
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Ok(())
    }
}

/// Returns `true` and clears the marker when the current macOS pasteboard
/// `changeCount` matches the last Meridian write. Returns `false` off macOS.
pub async fn consume_self_write<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        run_on_main(app, || unsafe {
            let count = objc2_app_kit::NSPasteboard::generalPasteboard().changeCount() as i64;
            Ok(SELF_WRITE_TRACKER.consume_if_matches(count))
        })
        .await
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageFormat, Rgba, RgbaImage};
    use std::path::PathBuf;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "meridian_pasteboard_{tag}_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn prepare_png_bytes_preserves_valid_png_verbatim() {
        let dir = temp_dir("png_exact");
        let path = dir.join("sample.png");
        let img = RgbaImage::from_pixel(2, 2, Rgba([12, 34, 56, 255]));
        img.save_with_format(&path, ImageFormat::Png).unwrap();
        let original = std::fs::read(&path).unwrap();

        let prepared = prepare_png_bytes(&path).unwrap();
        assert_eq!(prepared, original);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn prepare_png_bytes_transcodes_non_png_image_to_png() {
        let dir = temp_dir("bmp_to_png");
        let path = dir.join("sample.bmp");
        let img = RgbaImage::from_pixel(2, 2, Rgba([200, 100, 50, 255]));
        img.save_with_format(&path, ImageFormat::Bmp).unwrap();

        let prepared = prepare_png_bytes(&path).unwrap();
        assert!(prepared.starts_with(PNG_MAGIC));
        assert!(image::load_from_memory(&prepared).is_ok());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn prepare_png_bytes_rejects_missing_and_invalid_files() {
        let dir = temp_dir("invalid");
        let missing = dir.join("missing.png");
        assert!(prepare_png_bytes(&missing).is_err());

        let corrupt = dir.join("corrupt.png");
        std::fs::write(&corrupt, b"not an image").unwrap();
        assert!(prepare_png_bytes(&corrupt).is_err());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn self_write_tracker_matches_once_and_clears_on_external_copy() {
        let tracker = SelfWriteTracker::new();
        assert!(!tracker.consume_if_matches(42));

        tracker.record(42);
        assert!(tracker.consume_if_matches(42));
        assert!(!tracker.consume_if_matches(42));

        tracker.record(42);
        assert!(!tracker.consume_if_matches(43));
        assert!(!tracker.consume_if_matches(42));
    }
}
