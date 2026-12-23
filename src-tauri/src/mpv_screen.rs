//! MPV as the screen for the app: started on this computer and controlled over its IPC socket.
//!
//! The page can only open a stream from its own server, pause, seek, change speed and show a
//! line of text. It can never send MPV any other command.

use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
#[cfg(unix)]
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, State, WebviewWindow};

use crate::external_players::{leave_bundle, mpv_args, mpv_program, stream_url};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(8);
#[cfg(unix)]
const IPC_IO_TIMEOUT: Duration = Duration::from_secs(3);
const TEXT_MS: u32 = 6000;
const ANIME_ALANG: &str = "jpn,ja,jp,en,eng";

trait Pipe: Read + Write + Send {}
impl<T: Read + Write + Send> Pipe for T {}

enum MpvError {
    /// MPV replied to the command with an error message (e.g. property unavailable).
    Reply(String),
    /// The IPC transport failed (EOF, timeout, broken pipe).
    Io(String),
}

impl From<MpvError> for String {
    fn from(err: MpvError) -> Self {
        match err {
            MpvError::Reply(msg) | MpvError::Io(msg) => msg,
        }
    }
}

/// One MPV window and the connection to it. Requests are sent and answered one at a time.
struct Screen {
    child: Child,
    ipc: BufReader<Box<dyn Pipe>>,
    next_id: u64,
    #[cfg(unix)]
    socket_path: PathBuf,
}

#[cfg(unix)]
impl Drop for Screen {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.socket_path);
    }
}

impl Screen {
    fn request(&mut self, command: Value) -> Result<Value, MpvError> {
        self.next_id += 1;
        let id = self.next_id;
        let line = format!("{}\n", json!({ "command": command, "request_id": id }));
        let pipe = self.ipc.get_mut();
        pipe.write_all(line.as_bytes())
            .map_err(|e| MpvError::Io(e.to_string()))?;
        pipe.flush().map_err(|e| MpvError::Io(e.to_string()))?;
        loop {
            let mut reply = String::new();
            if self
                .ipc
                .read_line(&mut reply)
                .map_err(|e| MpvError::Io(e.to_string()))?
                == 0
            {
                return Err(MpvError::Io("MPV closed".into()));
            }
            // Events arrive on the same connection and are skipped
            let value: Value = serde_json::from_str(&reply).unwrap_or_default();
            if value["request_id"] == json!(id) {
                return if value["error"] == "success" {
                    Ok(value["data"].clone())
                } else {
                    Err(MpvError::Reply(value["error"].to_string()))
                };
            }
        }
    }

    fn property(&mut self, name: &str) -> Result<Value, MpvError> {
        self.request(json!(["get_property", name]))
    }

    fn set(&mut self, name: &str, value: Value) -> Result<(), MpvError> {
        self.request(json!(["set_property", name, value])).map(drop)
    }

    fn alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }
}

#[derive(Default)]
pub struct MpvScreen(Arc<Mutex<Option<Screen>>>);

impl MpvScreen {
    fn shared(&self) -> Arc<Mutex<Option<Screen>>> {
        Arc::clone(&self.0)
    }
}

/// Runs `action` on the open window if it is still alive. Returns None once MPV has closed.
fn with_open<T>(slot: &Mutex<Option<Screen>>, action: impl FnOnce(&mut Screen) -> T) -> Option<T> {
    let mut guard = slot.lock().unwrap_or_else(|e| e.into_inner());
    if !guard.as_mut().is_some_and(Screen::alive) {
        *guard = None;
    }
    guard.as_mut().map(action)
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenRequest {
    stream_path: String,
    title: String,
    start_sec: u32,
    /// In a watch party the room decides where to start, not a position MPV saved earlier.
    in_room: bool,
    #[serde(default)]
    paused: Option<bool>,
    #[serde(default)]
    is_anime: bool,
    #[serde(default)]
    subtitles_off: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvState {
    position: f64,
    paused: bool,
    speed: f64,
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
    let stream = std::os::unix::net::UnixStream::connect(path)?;
    stream.set_read_timeout(Some(IPC_IO_TIMEOUT))?;
    stream.set_write_timeout(Some(IPC_IO_TIMEOUT))?;
    Ok(Box::new(stream))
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
    if request.paused == Some(true) {
        args.push("--pause=yes".into());
    }
    args.extend(mpv_args(
        url,
        &request.title,
        request.start_sec,
        request.is_anime,
        request.subtitles_off,
    ));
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
                    #[cfg(unix)]
                    socket_path: PathBuf::from(&pipe),
                });
            }
            Err(_) if Instant::now() < deadline && matches!(child.try_wait(), Ok(None)) => {
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                #[cfg(unix)]
                let _ = std::fs::remove_file(&pipe);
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

fn reuse_properties(request: &OpenRequest) -> Vec<(&'static str, Value)> {
    let mut props = vec![
        ("resume-playback", json!(!request.in_room)),
        ("save-position-on-quit", json!(!request.in_room)),
        ("force-media-title", json!(request.title)),
        ("start", json!(mpv_start_option(request.start_sec))),
        (
            "sub-visibility",
            json!(if request.subtitles_off { "no" } else { "yes" }),
        ),
        (
            "alang",
            json!(if request.is_anime { ANIME_ALANG } else { "" }),
        ),
    ];
    if let Some(paused) = request.paused {
        props.push(("pause", json!(paused)));
    }
    props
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
    let slot = screen.shared();

    tauri::async_runtime::spawn_blocking(move || {
        // Hold the slot lock across reuse/spawn so concurrent mpv_open calls cannot race.
        let mut guard = slot.lock().unwrap_or_else(|e| e.into_inner());
        if !guard.as_mut().is_some_and(Screen::alive) {
            *guard = None;
        }
        if let Some(open) = guard.as_mut() {
            for (name, value) in reuse_properties(&request) {
                open.set(name, value)?;
            }
            open.request(json!(["loadfile", url, "replace"]))
                .map(drop)
                .map_err(String::from)?;
            return Ok(());
        }

        let program = mpv_program(&app)?;
        let opened = start(&program, &url, &request)?;
        *guard = Some(opened);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn read_optional_flag(open: &mut Screen, name: &str) -> Result<bool, MpvError> {
    match open.property(name) {
        Ok(value) => Ok(value.as_bool() == Some(true)),
        Err(MpvError::Reply(_)) => Ok(false),
        Err(err @ MpvError::Io(_)) => Err(err),
    }
}

fn read_state(open: &mut Screen) -> Result<MpvState, MpvError> {
    // There is no position until the video has loaded
    let position = match open.property("time-pos") {
        Ok(value) => value.as_f64(),
        Err(MpvError::Reply(_)) => None,
        Err(err @ MpvError::Io(_)) => return Err(err),
    };
    let speed = match open.property("speed") {
        Ok(value) => value
            .as_f64()
            .filter(|s| s.is_finite() && *s > 0.0)
            .unwrap_or(1.0),
        Err(MpvError::Reply(_)) => 1.0,
        Err(err @ MpvError::Io(_)) => return Err(err),
    };
    Ok(MpvState {
        position: position.unwrap_or(0.0),
        paused: read_optional_flag(open, "pause")?,
        speed,
        loading: position.is_none()
            || read_optional_flag(open, "seeking")?
            || read_optional_flag(open, "paused-for-cache")?,
        ended: read_optional_flag(open, "eof-reached")?,
    })
}

/// Where MPV is, or null once its window has been closed.
#[tauri::command]
pub async fn mpv_state(screen: State<'_, MpvScreen>) -> Result<Option<MpvState>, String> {
    let slot = screen.shared();
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = slot.lock().unwrap_or_else(|e| e.into_inner());
        if !guard.as_mut().is_some_and(Screen::alive) {
            *guard = None;
            return Ok(None);
        }
        let Some(open) = guard.as_mut() else {
            return Ok(None);
        };
        match read_state(open) {
            Ok(state) => Ok(Some(state)),
            Err(MpvError::Io(msg)) => {
                if !open.alive() {
                    *guard = None;
                    Ok(None)
                } else {
                    Err(msg)
                }
            }
            Err(MpvError::Reply(msg)) => Err(msg),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Deserialize)]
pub struct MpvChange {
    seek: Option<f64>,
    paused: Option<bool>,
    speed: Option<f64>,
}

#[tauri::command]
pub async fn mpv_apply(screen: State<'_, MpvScreen>, change: MpvChange) -> Result<(), String> {
    let slot = screen.shared();
    tauri::async_runtime::spawn_blocking(move || {
        with_open(&slot, |open| {
            if let Some(position) = change.seek.filter(|p| p.is_finite()) {
                open.request(json!(["seek", position.max(0.0), "absolute", "exact"]))
                    .map_err(String::from)?;
            }
            if let Some(speed) = change.speed.filter(|s| s.is_finite()) {
                open.set("speed", json!(speed.clamp(0.25, 4.0)))
                    .map_err(String::from)?;
            }
            if let Some(paused) = change.paused {
                open.set("pause", json!(paused)).map_err(String::from)?;
            }
            Ok(())
        })
        .unwrap_or(Ok(()))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Shows text over the video, on top of whatever theme the viewer uses.
#[tauri::command]
pub async fn mpv_show_text(screen: State<'_, MpvScreen>, text: String) -> Result<(), String> {
    let slot = screen.shared();
    let duration = if text.is_empty() { 0 } else { TEXT_MS };
    tauri::async_runtime::spawn_blocking(move || {
        with_open(&slot, |open| {
            open.request(json!(["show-text", text, duration]))
                .map(drop)
                .map_err(String::from)
        })
        .unwrap_or(Ok(()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn mpv_close(screen: State<'_, MpvScreen>) -> Result<(), String> {
    let slot = screen.shared();
    tauri::async_runtime::spawn_blocking(move || {
        let open = slot.lock().unwrap_or_else(|e| e.into_inner()).take();
        if let Some(mut open) = open {
            // Quitting lets MPV save what the viewer's settings ask for
            if open.request(json!(["quit"])).is_err() {
                let _ = open.child.kill();
            }
            std::thread::spawn(move || {
                let _ = open.child.wait();
                // `open` drops here, unlinking the Unix IPC socket after MPV exits.
            });
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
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
            paused: None,
            is_anime: true,
            subtitles_off: false,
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
    fn forwards_paused_and_track_preferences_on_spawn() {
        let mut req = request(false);
        req.paused = Some(true);
        req.is_anime = false;
        req.subtitles_off = true;
        let args = screen_args("http://media.test/stream", "pipe", &req);
        assert!(args.contains(&"--pause=yes".to_string()));
        assert!(args.contains(&"--sub-visibility=no".to_string()));
        assert!(!args.iter().any(|a| a.starts_with("--alang=")));
    }

    #[test]
    fn sets_resume_and_preferences_when_reusing_window() {
        let mut req = request(true);
        req.paused = Some(true);
        req.is_anime = false;
        req.subtitles_off = true;
        let props = reuse_properties(&req);
        assert!(props.contains(&("resume-playback", json!(false))));
        assert!(props.contains(&("save-position-on-quit", json!(false))));
        assert!(props.contains(&("pause", json!(true))));
        assert!(props.contains(&("sub-visibility", json!("no"))));
        assert!(props.contains(&("alang", json!(""))));
    }

    #[test]
    fn formats_start_property_for_episode_replacement() {
        assert_eq!(mpv_start_option(0), "none");
        assert_eq!(mpv_start_option(3960), "+3960");
    }

    #[test]
    fn serializes_speed_in_mpv_state() {
        let state = MpvState {
            position: 12.5,
            paused: false,
            speed: 1.5,
            loading: false,
            ended: false,
        };
        let value = serde_json::to_value(state).unwrap();
        assert_eq!(value["speed"], json!(1.5));
    }
}
