fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "open_server_picker",
            "external_players",
            "choose_external_player",
            "launch_external_player",
        ]),
    ))
    .expect("failed to run tauri-build");
}
