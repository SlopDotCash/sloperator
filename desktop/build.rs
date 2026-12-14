fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "host_run",
            "host_install",
            "host_stop",
            "host_say",
            "host_reset",
            "host_found",
            "host_write",
            "host_read",
            "host_remove",
            "host_list",
            "host_environment",
            "host_platform",
            "host_request",
            "host_keep",
            "host_recall",
            "host_open",
            "host_support",
            "host_notify",
            "host_attention",
            "host_quit_ready",
        ]),
    ))
    .expect("tauri build script")
}
