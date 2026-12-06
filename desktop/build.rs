fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "host_run",
            "host_request",
            "host_keep",
            "host_recall",
            "host_open",
            "host_support",
        ]),
    ))
    .expect("tauri build script")
}
