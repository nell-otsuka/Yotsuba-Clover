//! MPV as the screen for the app: started on this computer and controlled over its IPC socket.
//!
//! The page can only open a stream from its own server, pause, seek, change speed and show a
//! line of text. It can never send MPV any other command.

use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, State, WebviewWindow};

use crate::external_players::{leave_bundle, mpv_args, mpv_program, stream_url};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(8);
const TEXT_MS: u32 = 6000;

trait Pipe: Read + Write + Send {}
impl<T: Read + Write + Send> Pipe for T {}

/// One MPV window and the connection to it. Requests are sent and answered one at a time.
struct Screen {
    child: Child,
    ipc: BufReader<Box<dyn Pipe>>,
    next_id: u64,
}

impl Screen {
    fn request(&mut self, command: Value) -> Result<Value, String> {
        self.next_id += 1;
        let id = self.next_id;
        let line = format!("{}\n", json!({ "command": command, "request_id": id }));
        let pipe = self.ipc.get_mut();
        pipe.write_all(line.as_bytes()).map_err(|e| e.to_string())?;
        pipe.flush().map_err(|e| e.to_string())?;
        loop {
            let mut reply = String::new();
            if self.ipc.read_line(&mut reply).map_err(|e| e.to_string())? == 0 {
                return Err("MPV closed".into());
            }
            // Events arrive on the same connection and are skipped
            let value: Value = serde_json::from_str(&reply).unwrap_or_default();
            if value["request_id"] == json!(id) {
                return if value["error"] == "success" {
                    Ok(value["data"].clone())
                } else {
                    Err(value["error"].to_string())
                };
            }
        }
    }

    fn property(&mut self, name: &str) -> Result<Value, String> {
        self.request(json!(["get_property", name]))
    }

    fn set(&mut self, name: &str, value: Value) -> Result<(), String> {
        self.request(json!(["set_property", name, value])).map(drop)
    }

    fn alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }
}

#[derive(Default)]
pub struct MpvScreen(Mutex<Option<Screen>>);

impl MpvScreen {
    /// Runs `action` on the open window. None once MPV has been closed.
    fn with<T>(&self, action: impl FnOnce(&mut Screen) -> T) -> Option<T> {
        let mut slot = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if !slot.as_mut().is_some_and(Screen::alive) {
            *slot = None;
        }
        slot.as_mut().map(action)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenRequest {
    stream_path: String,
    title: String,
    start_sec: u32,
    /// In a watch party the room decides where to start, not a position MPV saved earlier.
    in_room: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvState {
    position: f64,
    paused: bool,
    /// Seeking or waiting for the network, so the position is not moving.
    loading: bool,
    ended: bool,
}

/// A name nobody else is using, so only this app talks to this window.
fn pipe_path() -> String {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let name = format!("yotsuba-mpv-{}-{nonce}", std::process::id());
    if cfg!(windows) {
        format!(r"\\.\pipe\{name}")
    } else {
        std::env::temp_dir().join(name).display().to_string()
    }
}

#[cfg(windows)]
fn connect(path: &str) -> std::io::Result<Box<dyn Pipe>> {
    let pipe = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)?;
    Ok(Box::new(pipe))
}

#[cfg(unix)]
fn connect(path: &str) -> std::io::Result<Box<dyn Pipe>> {
    Ok(Box::new(std::os::unix::net::UnixStream::connect(path)?))
}

fn screen_args(url: &str, pipe: &str, request: &OpenRequest) -> Vec<String> {
    let mut args = vec![
        format!("--input-ipc-server={pipe}"),
        "--force-window=yes".into(),
        "--keep-open=yes".into(),
    ];
    if request.in_room {
        args.push("--no-resume-playback".into());
        args.push("--save-position-on-quit=no".into());
    }
    args.extend(mpv_args(url, &request.title, request.start_sec));
    args
}

fn start(program: &Path, url: &str, request: &OpenRequest) -> Result<Screen, String> {
    let pipe = pipe_path();
    let mut command = Command::new(program);
    leave_bundle(&mut command);
    let mut child = command
        .args(screen_args(url, &pipe, request))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;

    let deadline = Instant::now() + CONNECT_TIMEOUT;
    loop {
        match connect(&pipe) {
            Ok(ipc) => {
                return Ok(Screen {
                    child,
                    ipc: BufReader::new(ipc),
                    next_id: 0,
                })
            }
            Err(_) if Instant::now() < deadline && matches!(child.try_wait(), Ok(None)) => {
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Could not connect to MPV".into());
            }
        }
    }
}

fn mpv_start_option(start_sec: u32) -> String {
    if start_sec > 0 {
        format!("+{start_sec}")
    } else {
        "none".into()
    }
}

/// Opens a video, in the window already open if there is one.
#[tauri::command]
pub async fn mpv_open(
    app: AppHandle,
    window: WebviewWindow,
    screen: State<'_, MpvScreen>,
    request: OpenRequest,
) -> Result<(), String> {
    let page = window.url().map_err(|e| e.to_string())?;
    let url = stream_url(&page, &request.stream_path)?.to_string();

    let start_option = mpv_start_option(request.start_sec);
    let replaced = screen.with(|open| {
        open.set("force-media-title", json!(request.title))?;
        open.set("start", json!(start_option))?;
        open.request(json!(["loadfile", url, "replace"]))
            .map(drop)
    });
    if let Some(result) = replaced {
        return result;
    }

    let opened = start(&mpv_program(&app)?, &url, &request)?;
    *screen.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(opened);
    Ok(())
}

/// Where MPV is, or null once its window has been closed.
#[tauri::command]
pub async fn mpv_state(screen: State<'_, MpvScreen>) -> Result<Option<MpvState>, String> {
    let state = screen.with(|open| {
        let flag = |value: Result<Value, String>| value.ok().and_then(|v| v.as_bool()) == Some(true);
        // There is no position until the video has loaded
        let position = open.property("time-pos").ok().and_then(|v| v.as_f64());
        Ok::<_, String>(MpvState {
            position: position.unwrap_or(0.0),
            paused: flag(open.property("pause")),
            loading: position.is_none()
                || flag(open.property("seeking"))
                || flag(open.property("paused-for-cache")),
            ended: flag(open.property("eof-reached")),
        })
    });
    Ok(state.and_then(Result::ok))
}

#[derive(Deserialize)]
pub struct MpvChange {
    seek: Option<f64>,
    paused: Option<bool>,
    speed: Option<f64>,
}

#[tauri::command]
pub async fn mpv_apply(screen: State<'_, MpvScreen>, change: MpvChange) -> Result<(), String> {
    screen
        .with(|open| {
            if let Some(position) = change.seek.filter(|p| p.is_finite()) {
                open.request(json!(["seek", position.max(0.0), "absolute", "exact"]))?;
            }
            if let Some(speed) = change.speed.filter(|s| s.is_finite()) {
                open.set("speed", json!(speed.clamp(0.25, 4.0)))?;
            }
            if let Some(paused) = change.paused {
                open.set("pause", json!(paused))?;
            }
            Ok(())
        })
        .unwrap_or(Ok(()))
}

/// Shows text over the video, on top of whatever theme the viewer uses.
#[tauri::command]
pub async fn mpv_show_text(screen: State<'_, MpvScreen>, text: String) -> Result<(), String> {
    screen
        .with(|open| {
            open.request(json!(["show-text", text, TEXT_MS]))
                .map(drop)
        })
        .unwrap_or(Ok(()))
}

#[tauri::command]
pub async fn mpv_close(screen: State<'_, MpvScreen>) -> Result<(), String> {
    let open = screen.0.lock().unwrap_or_else(|e| e.into_inner()).take();
    if let Some(mut open) = open {
        // Quitting lets MPV save what the viewer's settings ask for
        if open.request(json!(["quit"])).is_err() {
            let _ = open.child.kill();
        }
        std::thread::spawn(move || open.child.wait());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(in_room: bool) -> OpenRequest {
        OpenRequest {
            stream_path: String::new(),
            title: "--script=evil.lua".into(),
            start_sec: 90,
            in_room,
        }
    }

    #[test]
    fn keeps_the_viewers_setup_and_ends_with_the_stream() {
        let args = screen_args("http://media.test/stream", "pipe", &request(false));
        assert!(args.contains(&"--input-ipc-server=pipe".to_string()));
        assert!(args.contains(&"--force-media-title=--script=evil.lua".to_string()));
        assert!(!args.iter().any(|a| a.starts_with("--no-config")));
        assert!(!args.contains(&"--no-resume-playback".to_string()));
        assert_eq!(args.last().unwrap(), "http://media.test/stream");
    }

    #[test]
    fn ignores_saved_positions_in_a_room() {
        let args = screen_args("http://media.test/stream", "pipe", &request(true));
        assert!(args.contains(&"--no-resume-playback".to_string()));
        assert!(args.contains(&"--save-position-on-quit=no".to_string()));
    }

    #[test]
    fn formats_start_property_for_episode_replacement() {
        assert_eq!(mpv_start_option(0), "none");
        assert_eq!(mpv_start_option(3960), "+3960");
    }
}
