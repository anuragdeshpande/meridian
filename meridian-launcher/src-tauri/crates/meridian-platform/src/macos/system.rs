#![allow(deprecated)]
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Bool};
use objc2::{msg_send, msg_send_id};
use objc2_foundation::NSString;
use std::path::Path;

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> bool;
}

#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
}

pub fn is_accessibility_trusted() -> bool {
    unsafe { AXIsProcessTrusted() }
}

pub fn open_accessibility_prefs() {
    let _ = std::process::Command::new("open")
        .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
        .spawn();
}

pub fn is_screen_recording_trusted() -> bool {
    unsafe { CGPreflightScreenCaptureAccess() }
}

pub fn request_screen_recording_access() -> bool {
    let granted = unsafe { CGRequestScreenCaptureAccess() };
    let _ = std::process::Command::new("open")
        .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
        .spawn();
    granted
}

pub fn open_spotlight_shortcuts_prefs() {
    let _ = std::process::Command::new("open")
        .arg("x-apple.systempreferences:com.apple.Keyboard-Settings.extension")
        .spawn();
}

pub fn get_frontmost_app_pid() -> Option<i32> {
    unsafe {
        let workspace_class = AnyClass::get("NSWorkspace")?;
        let workspace: *mut AnyObject = msg_send![workspace_class, sharedWorkspace];
        if workspace.is_null() {
            log::warn!("[paste] get_frontmost_app_pid: sharedWorkspace returned null");
            return None;
        }
        let app: *mut AnyObject = msg_send![workspace, frontmostApplication];
        if app.is_null() {
            log::warn!("[paste] get_frontmost_app_pid: frontmostApplication returned null");
            return None;
        }
        let pid: i32 = msg_send![app, processIdentifier];
        log::info!("[paste] get_frontmost_app_pid: raw_pid={}", pid);
        if pid > 0 {
            Some(pid)
        } else {
            log::warn!("[paste] get_frontmost_app_pid: invalid pid={}", pid);
            None
        }
    }
}

pub fn get_frontmost_application_metadata() -> Option<(String, String, String, String)> {
    unsafe {
        let workspace_class = AnyClass::get("NSWorkspace")?;
        let workspace: *mut AnyObject = msg_send![workspace_class, sharedWorkspace];
        if workspace.is_null() {
            return None;
        }
        let app: *mut AnyObject = msg_send![workspace, frontmostApplication];
        if app.is_null() {
            return None;
        }

        let bid_obj: Option<Retained<NSString>> = msg_send_id![app, bundleIdentifier];
        let bid = bid_obj
            .map(|s: Retained<NSString>| s.to_string())
            .unwrap_or_default();

        let url: *mut AnyObject = msg_send![app, bundleURL];
        let path = if !url.is_null() {
            let path_obj: Option<Retained<NSString>> = msg_send_id![url, path];
            path_obj
                .map(|s: Retained<NSString>| s.to_string())
                .unwrap_or_default()
        } else {
            String::new()
        };

        let name_obj: Option<Retained<NSString>> = msg_send_id![app, localizedName];
        let name = name_obj
            .map(|s: Retained<NSString>| s.to_string())
            .unwrap_or_else(|| {
                Path::new(&path)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("Unknown")
                    .to_string()
            });

        let pid: i32 = msg_send![app, processIdentifier];
        let title = if pid > 0 && pid != std::process::id() as i32 {
            get_focused_window_title(pid).unwrap_or_default()
        } else {
            String::new()
        };
        Some((name, bid, path, title))
    }
}

fn get_focused_window_title(pid: i32) -> Option<String> {
    use std::ffi::{c_void, CStr};
    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXUIElementCreateApplication(pid: i32) -> *mut c_void;
        fn AXUIElementCopyAttributeValue(
            element: *mut c_void,
            attribute: *mut c_void,
            value: *mut *mut c_void,
        ) -> i32;
        fn CFRelease(cf: *mut c_void);
        fn CFStringGetCStringPtr(s: *mut c_void, encoding: u32) -> *const i8;
        fn CFStringGetLength(s: *mut c_void) -> isize;
        fn CFStringGetCString(s: *mut c_void, buf: *mut i8, buf_size: isize, encoding: u32)
            -> bool;
    }
    const K_CF_STRING_ENCODING_UTF8: u32 = 0x08000100;
    unsafe {
        let app_el = AXUIElementCreateApplication(pid);
        if app_el.is_null() {
            return None;
        }
        let focused_attr_ns = NSString::from_str("AXFocusedWindow");
        let mut focused: *mut c_void = std::ptr::null_mut();
        let err = AXUIElementCopyAttributeValue(
            app_el,
            Retained::as_ptr(&focused_attr_ns) as *mut _,
            &mut focused,
        );
        CFRelease(app_el);
        if err != 0 || focused.is_null() {
            return None;
        }
        let title_attr_ns = NSString::from_str("AXTitle");
        let mut title_val: *mut c_void = std::ptr::null_mut();
        let err2 = AXUIElementCopyAttributeValue(
            focused,
            Retained::as_ptr(&title_attr_ns) as *mut _,
            &mut title_val,
        );
        CFRelease(focused);
        if err2 != 0 || title_val.is_null() {
            return None;
        }
        let result = if !title_val.is_null() {
            let ptr = CFStringGetCStringPtr(title_val, K_CF_STRING_ENCODING_UTF8);
            if !ptr.is_null() {
                Some(CStr::from_ptr(ptr).to_string_lossy().into_owned())
            } else {
                let len = CFStringGetLength(title_val);
                if len > 0 {
                    let mut buf = vec![0u8; (len * 4 + 1) as usize];
                    if CFStringGetCString(
                        title_val,
                        buf.as_mut_ptr() as *mut i8,
                        buf.len() as isize,
                        K_CF_STRING_ENCODING_UTF8,
                    ) {
                        Some(
                            CStr::from_ptr(buf.as_ptr() as *const i8)
                                .to_string_lossy()
                                .into_owned(),
                        )
                    } else {
                        None
                    }
                } else {
                    Some(String::new())
                }
            }
        } else {
            None
        };
        CFRelease(title_val);
        result
    }
}

fn running_app_count(bundle_id: &str) -> usize {
    unsafe {
        let Some(cls) = AnyClass::get("NSRunningApplication") else {
            return 0;
        };
        let bid = NSString::from_str(bundle_id);
        let apps: *mut AnyObject = msg_send![cls, runningApplicationsWithBundleIdentifier: &*bid];
        if apps.is_null() {
            return 0;
        }
        msg_send![apps, count]
    }
}

pub fn is_app_running(bundle_id: &str) -> bool {
    running_app_count(bundle_id) > 0
}

pub fn activate_running_app(bundle_id: &str) -> bool {
    unsafe {
        let Some(cls) = AnyClass::get("NSRunningApplication") else {
            return false;
        };
        let bid = NSString::from_str(bundle_id);
        let apps: *mut AnyObject = msg_send![cls, runningApplicationsWithBundleIdentifier: &*bid];
        if apps.is_null() {
            return false;
        }
        let count: usize = msg_send![apps, count];
        if count == 0 {
            return false;
        }
        let app: *mut AnyObject = msg_send![apps, objectAtIndex: 0usize];
        if app.is_null() {
            return false;
        }
        const OPTS: u64 = (1 << 0) | (1 << 1);
        let _: Bool = msg_send![app, activateWithOptions: OPTS];
        true
    }
}

#[link(name = "CoreServices", kind = "framework")]
extern "C" {
    fn LSCopyDefaultHandlerForURLScheme(
        in_url_scheme: *const std::ffi::c_void,
    ) -> *const std::ffi::c_void;
    fn LSSetDefaultHandlerForURLScheme(
        in_url_scheme: *const std::ffi::c_void,
        in_role_handler_bundle_id: *const std::ffi::c_void,
    ) -> i32;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFRelease(cf: *mut std::ffi::c_void);
}

/// Return the bundle identifier currently registered as the default handler for `scheme` (e.g. `"raycast"`).
pub fn get_default_url_scheme_handler(scheme: &str) -> Option<String> {
    if scheme.trim().is_empty() {
        return None;
    }
    unsafe {
        let ns_scheme = NSString::from_str(scheme);
        let cf_scheme = &*ns_scheme as *const NSString as *const std::ffi::c_void;
        let cf_handler = LSCopyDefaultHandlerForURLScheme(cf_scheme);
        if cf_handler.is_null() {
            return None;
        }
        let handler = (&*(cf_handler as *const NSString)).to_string();
        CFRelease(cf_handler as *mut std::ffi::c_void);
        if handler.is_empty() {
            None
        } else {
            Some(handler)
        }
    }
}

/// Set the default macOS handler bundle identifier for `scheme` via LaunchServices.
pub fn set_default_url_scheme_handler(scheme: &str, bundle_id: &str) -> Result<(), i32> {
    if scheme.trim().is_empty() || bundle_id.trim().is_empty() {
        return Err(-50); // paramErr
    }
    unsafe {
        let ns_scheme = NSString::from_str(scheme);
        let ns_bundle_id = NSString::from_str(bundle_id);
        let status = LSSetDefaultHandlerForURLScheme(
            &*ns_scheme as *const NSString as *const std::ffi::c_void,
            &*ns_bundle_id as *const NSString as *const std::ffi::c_void,
        );
        if status == 0 {
            Ok(())
        } else {
            Err(status)
        }
    }
}

/// Return `true` if an application bundle with `bundle_id` is registered with LaunchServices.
pub fn is_bundle_installed(bundle_id: &str) -> bool {
    if bundle_id.trim().is_empty() {
        return false;
    }
    unsafe {
        let Some(workspace_class) = AnyClass::get("NSWorkspace") else {
            return false;
        };
        let workspace: *mut AnyObject = msg_send![workspace_class, sharedWorkspace];
        if workspace.is_null() {
            return false;
        }
        let bid = NSString::from_str(bundle_id);
        let url: *mut AnyObject =
            msg_send![workspace, URLForApplicationWithBundleIdentifier: &*bid];
        !url.is_null()
    }
}

#[cfg(test)]
mod tests {
    use super::{get_default_url_scheme_handler, is_bundle_installed};

    #[test]
    fn finder_bundle_is_installed_on_macos() {
        assert!(is_bundle_installed("com.apple.finder"));
        assert!(!is_bundle_installed("com.meridian.nonexistent.bundle.id"));
        assert!(!is_bundle_installed(""));
    }

    #[test]
    fn empty_scheme_has_no_handler() {
        assert_eq!(get_default_url_scheme_handler(""), None);
    }
}
