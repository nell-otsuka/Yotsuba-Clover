mod external_players;
mod mpv_screen;
mod screenshots;
mod server_launcher;

use tauri::{Url, WebviewWindow};

#[tauri::command]
fn open_server_picker(window: WebviewWindow) -> Result<(), String> {
    #[cfg(windows)]
    let url_str = "http://tauri.localhost/index.html?switch=1";
    #[cfg(not(windows))]
    let url_str = "tauri://localhost/index.html?switch=1";

    let parsed = Url::parse(url_str).map_err(|e| e.to_string())?;
    window.navigate(parsed).map_err(|e| e.to_string())
}

pub fn run() {
    // On the homeserver host, auto-start the local Node server on :5175 if stopped.
    // On remote friends' PCs this is an instant no-op (<1ms).
    server_launcher::ensure_local_server();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(mpv_screen::MpvScreen::default())
        .invoke_handler(tauri::generate_handler![
            open_server_picker,
            external_players::external_players,
            external_players::choose_external_player,
            external_players::launch_external_player,
            mpv_screen::mpv_open,
            mpv_screen::mpv_state,
            mpv_screen::mpv_apply,
            mpv_screen::mpv_show_text,
            mpv_screen::mpv_close,
            screenshots::screenshot_settings,
            screenshots::set_screenshot_saving,
            screenshots::choose_screenshot_folder,
            screenshots::save_screenshot
        ])
        .run(tauri::generate_context!())
        .expect("error while running Yotsuba Clover desktop");
}
