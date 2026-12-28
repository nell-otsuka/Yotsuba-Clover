//! Finds and installs new versions of the desktop app.
//!
//! The page only asks. Where versions come from and which key signed them is fixed in the app, so a
//! page can never choose what gets installed.

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::AppHandle;
use tauri_plugin_updater::{Update, UpdaterExt};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppVersion {
    version: String,
    /// False when the system installs new versions, as on NixOS.
    can_update: bool,
}

#[tauri::command]
pub fn app_version(app: AppHandle) -> AppVersion {
    AppVersion {
        version: app.package_info().version.to_string(),
        can_update: tauri::utils::platform::bundle_type().is_some(),
    }
}

async fn find(app: &AppHandle) -> Result<Option<Update>, String> {
    if tauri::utils::platform::bundle_type().is_none() {
        return Ok(None);
    }
    let handle = app.clone();
    app.updater_builder()
        // The Windows installer ends the app without the usual exit event
        .on_before_exit(move || {
            crate::mpv_screen::shutdown_on_exit(&handle);
            handle.cleanup_before_exit();
        })
        .build()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())
}

/// The new version, or null when this is the newest one.
#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> Result<Option<String>, String> {
    Ok(find(&app).await?.map(|update| update.version))
}

/// Downloads and installs the new version, then opens it. Sends the download progress in percent.
#[tauri::command]
pub async fn install_update(app: AppHandle, on_progress: Channel<u64>) -> Result<(), String> {
    let update = find(&app).await?.ok_or("This is already the newest version")?;
    let (mut done, mut shown) = (0, 0);
    let bytes = update
        .download(
            |chunk, total| {
                done += chunk as u64;
                let percent = total.map_or(0, |total| done * 100 / total.max(1));
                if percent > shown {
                    shown = percent;
                    let _ = on_progress.send(percent);
                }
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    // Ubuntu and Debian ask for the password here, which can take a while
    tauri::async_runtime::spawn_blocking(move || update.install(bytes))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    crate::mpv_screen::shutdown_on_exit(&app);
    app.restart();
}
