mod mpv_embed;
mod server_launcher;

use mpv_embed::MpvManager;
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State, WindowEvent};

struct AppState {
    mpv: Mutex<MpvManager>,
}

#[tauri::command]
fn mpv_load(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    start_sec: Option<f64>,
    volume: Option<f64>,
    muted: Option<bool>,
    speed: Option<f64>,
    mpv_path: Option<String>,
) -> Result<(), String> {
    let mut mpv = state.mpv.lock().map_err(|_| "Lock poisoned".to_string())?;
    mpv.ensure_started(&app, mpv_path.as_deref())?;

    if let Some(v) = volume {
        let _ = mpv.send_json(&json!({ "command": ["set_property", "volume", v] }));
    }
    if let Some(m) = muted {
        let _ = mpv.send_json(&json!({ "command": ["set_property", "mute", m] }));
    }
    if let Some(s) = speed {
        let _ = mpv.send_json(&json!({ "command": ["set_property", "speed", s] }));
    }

    let start = start_sec.unwrap_or(0.0);
    if start > 2.0 {
        let _ = mpv.send_json(&json!({
            "command": ["set_property", "start", format!("+{start:.1}")]
        }));
    } else {
        let _ = mpv.send_json(&json!({
            "command": ["set_property", "start", "none"]
        }));
    }
    let _ = mpv.send_json(&json!({ "command": ["loadfile", url, "replace"] }));
    let _ = mpv.send_json(&json!({ "command": ["set_property", "pause", false] }));
    Ok(())
}

#[tauri::command]
fn mpv_set_bounds(
    state: State<'_, AppState>,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<(), String> {
    let mut mpv = state.mpv.lock().map_err(|_| "Lock poisoned".to_string())?;
    mpv.set_bounds(x, y, width, height);
    Ok(())
}

#[tauri::command]
fn mpv_command(state: State<'_, AppState>, args: Vec<Value>) -> Result<(), String> {
    let mut mpv = state.mpv.lock().map_err(|_| "Lock poisoned".to_string())?;
    mpv.send_json(&json!({ "command": args }))
}

#[tauri::command]
fn mpv_hide(state: State<'_, AppState>) -> Result<(), String> {
    let mut mpv = state.mpv.lock().map_err(|_| "Lock poisoned".to_string())?;
    let _ = mpv.send_json(&json!({ "command": ["stop"] }));
    mpv.hide();
    Ok(())
}

pub fn run() {
    // Eliminate white flash before WebView2 initializes
    std::env::set_var("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "00000000");

    // Ensure local Mieru Stream Node server is running on :5175
    server_launcher::ensure_local_server();

    tauri::Builder::default()
        .manage(AppState {
            mpv: Mutex::new(MpvManager::default()),
        })
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                #[cfg(windows)]
                if let Ok(hwnd) = window.hwnd() {
                    if let Ok(mut mpv) = app.state::<AppState>().mpv.lock() {
                        mpv.attach_parent(hwnd.0 as isize);
                    }
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            let state = window.state::<AppState>();
            match event {
                WindowEvent::Resized(_) => {
                    if let Ok(mpv) = state.mpv.lock() {
                        mpv.sync_backdrop_size();
                    }
                }
                WindowEvent::Destroyed => {
                    if let Ok(mut mpv) = state.mpv.lock() {
                        mpv.shutdown();
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            mpv_load,
            mpv_set_bounds,
            mpv_command,
            mpv_hide
        ])
        .run(tauri::generate_context!())
        .expect("error while running Mieru Stream desktop");
}
