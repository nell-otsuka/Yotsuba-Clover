//! Saves player screenshots to a folder on the viewer's own computer.
//!
//! The page only sends the picture and a suggested name. The folder is picked in a native dialog
//! and stored here, so a page can never choose where files are written.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const SETTINGS_FILE: &str = "screenshots.json";
const FOLDER_NAME: &str = "Yotsuba Clover";
const NAME_HEADER: &str = "x-file-name";
const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";
const MAX_BYTES: usize = 64 * 1024 * 1024;
const MAX_NAME_CHARS: usize = 150;

#[derive(Serialize, Deserialize)]
#[serde(default)]
struct SavedSettings {
    save_to_folder: bool,
    folder: Option<PathBuf>,
}

impl Default for SavedSettings {
    fn default() -> Self {
        Self {
            save_to_folder: true,
            folder: None,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotSettings {
    save_to_folder: bool,
    folder: String,
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join(SETTINGS_FILE))
}

fn load_saved(app: &AppHandle) -> SavedSettings {
    settings_path(app)
        .ok()
        .and_then(|path| std::fs::read_to_string(path).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn store_saved(app: &AppHandle, saved: &SavedSettings) -> Result<(), String> {
    let path = settings_path(app)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(saved).map_err(|e| e.to_string())?;
    std::fs::write(path, text).map_err(|e| e.to_string())
}

fn default_folder(app: &AppHandle) -> Result<PathBuf, String> {
    let pictures = app
        .path()
        .picture_dir()
        .or_else(|_| app.path().home_dir().map(|home| home.join("Pictures")))
        .map_err(|e| e.to_string())?;
    Ok(pictures.join(FOLDER_NAME))
}

fn folder(app: &AppHandle, saved: &SavedSettings) -> Result<PathBuf, String> {
    match &saved.folder {
        Some(path) if path.is_absolute() => Ok(path.clone()),
        _ => default_folder(app),
    }
}

fn current(app: &AppHandle) -> Result<ScreenshotSettings, String> {
    let saved = load_saved(app);
    Ok(ScreenshotSettings {
        save_to_folder: saved.save_to_folder,
        folder: folder(app, &saved)?.display().to_string(),
    })
}

/// Turns `%XX` sequences back into bytes, so names can carry any language through a header.
fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = bytes
            .get(i + 1..i + 3)
            .and_then(|pair| std::str::from_utf8(pair).ok())
            .and_then(|pair| u8::from_str_radix(pair, 16).ok());
        match (bytes[i], hex) {
            (b'%', Some(byte)) => {
                out.push(byte);
                i += 3;
            }
            (byte, _) => {
                out.push(byte);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A plain file name: no folders, no characters Windows refuses, always ending in `.png`.
fn safe_file_name(suggested: &str) -> String {
    let stem = suggested.strip_suffix(".png").unwrap_or(suggested);
    let cleaned: String = stem
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => ' ',
            c if c.is_control() => ' ',
            c => c,
        })
        .take(MAX_NAME_CHARS)
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').trim();
    let stem = if trimmed.is_empty() {
        "Screenshot"
    } else {
        trimmed
    };
    format!("{stem}.png")
}

/// Adds ` (2)`, ` (3)` and so on so an older screenshot is never replaced.
fn free_path(dir: &Path, file_name: &str) -> PathBuf {
    let first = dir.join(file_name);
    if !first.exists() {
        return first;
    }
    let stem = file_name.strip_suffix(".png").unwrap_or(file_name);
    (2..)
        .map(|n| dir.join(format!("{stem} ({n}).png")))
        .find(|path| !path.exists())
        .unwrap_or(first)
}

#[tauri::command]
pub async fn screenshot_settings(app: AppHandle) -> Result<ScreenshotSettings, String> {
    current(&app)
}

#[tauri::command]
pub async fn set_screenshot_saving(
    app: AppHandle,
    enabled: bool,
) -> Result<ScreenshotSettings, String> {
    let mut saved = load_saved(&app);
    saved.save_to_folder = enabled;
    store_saved(&app, &saved)?;
    current(&app)
}

#[tauri::command]
pub async fn choose_screenshot_folder(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<ScreenshotSettings, String> {
    let picked = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Choose a screenshot folder")
        .blocking_pick_folder();
    if let Some(picked) = picked {
        let path = picked.into_path().map_err(|e| e.to_string())?;
        if !path.is_absolute() || !path.is_dir() {
            return Err("That is not a folder".into());
        }
        let mut saved = load_saved(&app);
        saved.folder = Some(path);
        store_saved(&app, &saved)?;
    }
    current(&app)
}

/// Writes the PNG sent as the raw request body. Returns where it was saved, or nothing when
/// saving to a folder is turned off.
#[tauri::command]
pub async fn save_screenshot(
    app: AppHandle,
    request: Request<'_>,
) -> Result<Option<String>, String> {
    let saved = load_saved(&app);
    if !saved.save_to_folder {
        return Ok(None);
    }
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The screenshot is missing".into());
    };
    if bytes.len() > MAX_BYTES || !bytes.starts_with(PNG_SIGNATURE) {
        return Err("That is not a PNG picture".into());
    }
    let suggested = request
        .headers()
        .get(NAME_HEADER)
        .and_then(|value| value.to_str().ok())
        .map(percent_decode)
        .unwrap_or_default();

    let dir = folder(&app, &saved)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = free_path(&dir, &safe_file_name(&suggested));
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(Some(path.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_cannot_leave_the_folder() {
        assert_eq!(safe_file_name("../../evil"), ".. evil.png");
        assert!(!safe_file_name("../../evil").contains('/'));
        assert!(!safe_file_name("a\\b").contains('\\'));
        assert_eq!(safe_file_name("C:\\Windows\\x"), "C  Windows x.png");
        assert_eq!(safe_file_name(""), "Screenshot.png");
        assert_eq!(safe_file_name("..."), "Screenshot.png");
        assert_eq!(
            safe_file_name("Madoka - E01 - 14m05s.png"),
            "Madoka - E01 - 14m05s.png"
        );
        assert_eq!(safe_file_name(&"x".repeat(400)).len(), MAX_NAME_CHARS + 4);
    }

    #[test]
    fn decodes_names_in_any_language() {
        assert_eq!(percent_decode("Madoka%20-%20E01"), "Madoka - E01");
        assert_eq!(percent_decode("%E9%AD%94%E6%B3%95"), "魔法");
        assert_eq!(percent_decode("100%"), "100%");
    }

    #[test]
    fn never_replaces_an_older_screenshot() {
        let dir = std::env::temp_dir().join(format!("yotsuba-shots-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("Shot.png"), "").unwrap();
        std::fs::write(dir.join("Shot (2).png"), "").unwrap();
        assert_eq!(free_path(&dir, "Shot.png"), dir.join("Shot (3).png"));
        assert_eq!(free_path(&dir, "New.png"), dir.join("New.png"));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
