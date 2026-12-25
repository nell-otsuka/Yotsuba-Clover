fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "open_server_picker",
            "set_server_origin",
            "external_players",
            "choose_external_player",
            "launch_external_player",
            "mpv_open",
            "mpv_state",
            "mpv_apply",
            "mpv_show_text",
            "mpv_close",
            "screenshot_settings",
            "set_screenshot_saving",
            "choose_screenshot_folder",
            "save_screenshot",
            "app_version",
            "check_for_update",
            "install_update",
        ]),
    ))
    .expect("failed to run tauri-build");
}
