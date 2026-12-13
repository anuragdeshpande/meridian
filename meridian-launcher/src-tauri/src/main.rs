// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    meridian_lib::apply_linux_webkit_dmabuf_workaround();
    meridian_lib::apply_linux_colrv1_font_workaround();
    meridian_lib::run()
}
