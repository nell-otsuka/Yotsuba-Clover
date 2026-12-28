//! MPV as the screen for the app: started on this computer and controlled over its IPC socket.
//!
//! The page can only open a stream from its own server, pause, seek, change speed and show a
//! line of text. It can never send MPV any other command.

use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
#[cfg(unix)]
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex, TryLockError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State, WebviewWindow};

use crate::external_players::{leave_bundle, mpv_args, mpv_program, stream_url, subtitle_codes};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(8);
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

struct ChildProcess {
    child: Mutex<Child>,
    generation: AtomicU64,
    #[cfg(unix)]
    socket_path: PathBuf,
}

#[cfg(unix)]
impl Drop for ChildProcess {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.socket_path);
    }
}

impl ChildProcess {
    fn generation(&self) -> u64 {
        self.generation.load(Ordering::SeqCst)
    }

    fn set_generation(&self, generation: u64) {
        self.generation.fetch_max(generation, Ordering::SeqCst);
    }

    fn try_wait_alive(&self) -> bool {
        matches!(
            self.child
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .try_wait(),
            Ok(None)
        )
    }

    fn kill_and_wait(&self) {
        let mut child = self.child.lock().unwrap_or_else(|e| e.into_inner());
        let _ = child.kill();
        let _ = child.wait();
        #[cfg(unix)]
        let _ = std::fs::remove_file(&self.socket_path);
    }

    fn wait_reap(&self) {
        let mut child = self.child.lock().unwrap_or_else(|e| e.into_inner());
        let _ = child.wait();
        #[cfg(unix)]
        let _ = std::fs::remove_file(&self.socket_path);
    }
}

struct IpcRequest {
    command: Value,
    reply: mpsc::Sender<Result<Value, MpvError>>,
}

fn send_ipc_command(
    ipc: &mut BufReader<Box<dyn Pipe>>,
    id: u64,
    command: Value,
) -> Result<Value, MpvError> {
    let line = format!("{}\n", json!({ "command": command, "request_id": id }));
    let pipe = ipc.get_mut();
    pipe.write_all(line.as_bytes())
        .map_err(|e| MpvError::Io(e.to_string()))?;
    pipe.flush().map_err(|e| MpvError::Io(e.to_string()))?;
    loop {
        let mut reply = String::new();
        if ipc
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

fn run_ipc_worker(mut ipc: BufReader<Box<dyn Pipe>>, rx: mpsc::Receiver<IpcRequest>) {
    let mut next_id: u64 = 0;
    while let Ok(req) = rx.recv() {
        next_id += 1;
        let result = send_ipc_command(&mut ipc, next_id, req.command);
        let io_failed = matches!(result, Err(MpvError::Io(_)));
        let _ = req.reply.send(result);
        if io_failed {
            break;
        }
    }
}

/// One MPV window and the connection to it. Requests are sent and answered one at a time on a
/// worker thread so IPC timeouts work identically on Windows named pipes and Unix sockets.
struct Screen {
    process: Arc<ChildProcess>,
    ipc_tx: mpsc::Sender<IpcRequest>,
}

impl Screen {
    fn from_pipe(process: Arc<ChildProcess>, ipc: Box<dyn Pipe>) -> Self {
        let (ipc_tx, ipc_rx) = mpsc::channel();
        std::thread::spawn(move || run_ipc_worker(BufReader::new(ipc), ipc_rx));
        Self { process, ipc_tx }
    }

    fn request(&mut self, command: Value) -> Result<Value, MpvError> {
        self.request_with_timeout(command, IPC_IO_TIMEOUT)
    }

    fn request_with_timeout(
        &mut self,
        command: Value,
        timeout: Duration,
    ) -> Result<Value, MpvError> {
        let (reply_tx, reply_rx) = mpsc::channel();
        self.ipc_tx
            .send(IpcRequest {
                command,
                reply: reply_tx,
            })
            .map_err(|_| MpvError::Io("MPV closed".into()))?;
        match reply_rx.recv_timeout(timeout) {
            Ok(result) => result,
            Err(mpsc::RecvTimeoutError::Timeout) => Err(MpvError::Io("MPV does not answer".into())),
            Err(mpsc::RecvTimeoutError::Disconnected) => Err(MpvError::Io("MPV closed".into())),
        }
    }

    fn property(&mut self, name: &str) -> Result<Value, MpvError> {
        self.request(json!(["get_property", name]))
    }

    fn set(&mut self, name: &str, value: Value) -> Result<(), MpvError> {
        self.request(json!(["set_property", name, value])).map(drop)
    }

    fn alive(&self) -> bool {
        self.process.try_wait_alive()
    }
}

#[derive(Default)]
struct ScreenState {
    screen: Mutex<Option<Screen>>,
    active_child: Mutex<Option<Arc<ChildProcess>>>,
    shutting_down: AtomicBool,
    open_generation: AtomicU64,
}

impl ScreenState {
    fn abort_reason(&self, generation: u64) -> Option<String> {
        if self.shutting_down.load(Ordering::SeqCst) {
            Some("The app is closing".into())
        } else if self.open_generation.load(Ordering::SeqCst) != generation {
            Some("MPV was closed".into())
        } else {
            None
        }
    }

    fn close_up_to(&self, close_gen: u64) {
        match self.screen.try_lock() {
            Ok(mut guard) => {
                if let Some(mut open) = take_screen_up_to(&mut guard, close_gen) {
                    clear_matching_child(&self.active_child, &open.process);
                    let process = Arc::clone(&open.process);
                    // Quitting lets MPV save what the viewer's settings ask for
                    let quit_failed = open.request(json!(["quit"])).is_err();
                    drop(open);
                    if quit_failed {
                        process.kill_and_wait();
                    } else {
                        std::thread::spawn(move || {
                            process.wait_reap();
                        });
                    }
                } else if let Some(proc) = take_child_up_to(&self.active_child, close_gen) {
                    proc.kill_and_wait();
                }
            }
            Err(TryLockError::WouldBlock) | Err(TryLockError::Poisoned(_)) => {
                // An IPC call is currently in flight or hung; kill the child immediately so
                // the blocked pipe unblocks and cleans up its worker thread.
                if let Some(proc) = take_child_up_to(&self.active_child, close_gen) {
                    proc.kill_and_wait();
                }
            }
        }
    }
}

#[derive(Default)]
pub struct MpvScreen(Arc<ScreenState>);

impl MpvScreen {
    fn shared(&self) -> Arc<ScreenState> {
        Arc::clone(&self.0)
    }
}

fn clear_matching_child(
    slot: &Mutex<Option<Arc<ChildProcess>>>,
    target: &Arc<ChildProcess>,
) {
    let mut active = slot.lock().unwrap_or_else(|e| e.into_inner());
    if active.as_ref().is_some_and(|cur| Arc::ptr_eq(cur, target)) {
        *active = None;
    }
}

fn take_screen_up_to(slot: &mut Option<Screen>, close_gen: u64) -> Option<Screen> {
    if slot
        .as_ref()
        .is_some_and(|open| open.process.generation() <= close_gen)
    {
        slot.take()
    } else {
        None
    }
}

fn take_child_up_to(
    slot: &Mutex<Option<Arc<ChildProcess>>>,
    close_gen: u64,
) -> Option<Arc<ChildProcess>> {
    let mut active = slot.lock().unwrap_or_else(|e| e.into_inner());
    if active
        .as_ref()
        .is_some_and(|cur| cur.generation() <= close_gen)
    {
        active.take()
    } else {
        None
    }
}

/// Runs `action` on the open window if it is still alive. Returns None once MPV has closed.
fn with_open<T>(state: &ScreenState, action: impl FnOnce(&mut Screen) -> T) -> Option<T> {
    let mut guard = state.screen.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(open) = guard.as_ref() {
        if !open.alive() {
            clear_matching_child(&state.active_child, &open.process);
            *guard = None;
        }
    }
    guard.as_mut().map(action)
}

/// Synchronously kills any open MPV process and unlinks its Unix IPC socket when the app exits.
pub(crate) fn shutdown_on_exit(app: &AppHandle) {
    let Some(state) = app.try_state::<MpvScreen>() else {
        return;
    };
    state.0.shutting_down.store(true, Ordering::SeqCst);
    state.0.open_generation.fetch_add(1, Ordering::SeqCst);
    // Kill the active child first without blocking on any hung IPC call holding `screen`.
    let proc = state
        .0
        .active_child
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take();
    if let Some(proc) = proc {
        proc.kill_and_wait();
    }
    if let Ok(mut guard) = state.0.screen.try_lock() {
        if let Some(open) = guard.take() {
            drop(open.ipc_tx);
            open.process.kill_and_wait();
        }
    };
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
    #[serde(default)]
    subtitle_languages: Option<String>,
    /// Tracks chosen on the page, counted from 1. Without one, the languages decide.
    #[serde(default)]
    audio_track: Option<u32>,
    #[serde(default)]
    subtitle_track: Option<u32>,
    /// Subtitles with a file of their own, on the page's own server.
    #[serde(default)]
    subtitle_paths: Vec<String>,
}

/// The number of a track, or what lets MPV choose.
fn track_id(track: Option<u32>) -> String {
    track.map_or_else(|| "auto".into(), |n| n.to_string())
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
    // Request timeouts are enforced via recv_timeout on the IPC worker channel so transient
    // stalls match Windows named pipes instead of terminating the worker thread.
    let stream = std::os::unix::net::UnixStream::connect(path)?;
    Ok(Box::new(stream))
}

fn screen_args(
    url: &str,
    subtitles: &[String],
    pipe: &str,
    request: &OpenRequest,
) -> Vec<String> {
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
    if request.audio_track.is_some() {
        args.push(format!("--aid={}", track_id(request.audio_track)));
    }
    if request.subtitle_track.is_some() {
        args.push(format!("--sid={}", track_id(request.subtitle_track)));
    }
    args.extend(subtitles.iter().map(|url| format!("--sub-file={url}")));
    args.extend(mpv_args(
        url,
        &request.title,
        request.start_sec,
        request.is_anime,
        request.subtitles_off,
        request.subtitle_languages.as_deref(),
    ));
    args
}

fn start(
    program: &Path,
    url: &str,
    subtitles: &[String],
    request: &OpenRequest,
    state: &ScreenState,
    generation: u64,
) -> Result<Screen, String> {
    let pipe = pipe_path();
    let mut command = Command::new(program);
    leave_bundle(&mut command);
    let child = command
        .args(screen_args(url, subtitles, &pipe, request))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;

    let process = Arc::new(ChildProcess {
        child: Mutex::new(child),
        generation: AtomicU64::new(generation),
        #[cfg(unix)]
        socket_path: PathBuf::from(&pipe),
    });
    *state.active_child.lock().unwrap_or_else(|e| e.into_inner()) = Some(Arc::clone(&process));

    let deadline = Instant::now() + CONNECT_TIMEOUT;
    loop {
        if let Some(reason) = state.abort_reason(generation) {
            clear_matching_child(&state.active_child, &process);
            process.kill_and_wait();
            return Err(reason);
        }
        match connect(&pipe) {
            Ok(ipc) => {
                return Ok(Screen::from_pipe(process, ipc));
            }
            Err(_) if Instant::now() < deadline && process.try_wait_alive() => {
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(_) => {
                clear_matching_child(&state.active_child, &process);
                process.kill_and_wait();
                return Err("MPV did not open".into());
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

fn reuse_properties(request: &OpenRequest, subtitles: &[String]) -> Vec<(&'static str, Value)> {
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
            "slang",
            json!(subtitle_codes(request.subtitle_languages.as_deref())),
        ),
        (
            "alang",
            json!(if request.is_anime { ANIME_ALANG } else { "" }),
        ),
        ("options/sub-files", json!(subtitles)),
    ];
    if let Some(paused) = request.paused {
        props.push(("pause", json!(paused)));
    }
    props
}

/// Named, since newer versions of MPV put one more argument before the options. The tracks go with
/// the video, as setting them before would look for them in the one that is still open.
fn load_command(url: &str, request: &OpenRequest) -> Value {
    json!({
        "name": "loadfile",
        "url": url,
        "flags": "replace",
        "options": {
            "aid": track_id(request.audio_track),
            "sid": track_id(request.subtitle_track),
        },
    })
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
    let subtitles = request
        .subtitle_paths
        .iter()
        .map(|path| stream_url(&page, path).map(|url| url.to_string()))
        .collect::<Result<Vec<_>, _>>()?;
    let slot = screen.shared();
    let generation = slot.open_generation.load(Ordering::SeqCst);

    tauri::async_runtime::spawn_blocking(move || {
        if let Some(reason) = slot.abort_reason(generation) {
            return Err(reason);
        }
        // Hold the slot lock across reuse/spawn so concurrent mpv_open calls cannot race.
        let mut guard = slot.screen.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(reason) = slot.abort_reason(generation) {
            return Err(reason);
        }
        if let Some(open) = guard.as_ref() {
            if !open.alive() {
                clear_matching_child(&slot.active_child, &open.process);
                *guard = None;
            }
        }
        if let Some(open) = guard.as_mut() {
            open.process.set_generation(generation);
            let reuse_result = (|| -> Result<(), MpvError> {
                for (name, value) in reuse_properties(&request, &subtitles) {
                    open.set(name, value)?;
                }
                open.request(load_command(&url, &request)).map(drop)
            })();
            match reuse_result {
                Ok(()) => return Ok(()),
                Err(MpvError::Reply(msg)) => return Err(msg),
                Err(MpvError::Io(_)) => {
                    if let Some(stale) = guard.take() {
                        clear_matching_child(&slot.active_child, &stale.process);
                        drop(stale.ipc_tx);
                        stale.process.kill_and_wait();
                    }
                    if let Some(reason) = slot.abort_reason(generation) {
                        return Err(reason);
                    }
                }
            }
        }

        if let Some(reason) = slot.abort_reason(generation) {
            return Err(reason);
        }
        let program = mpv_program(&app)?;
        let opened = start(&program, &url, &subtitles, &request, &slot, generation)?;
        if let Some(reason) = slot.abort_reason(generation) {
            clear_matching_child(&slot.active_child, &opened.process);
            drop(opened.ipc_tx);
            opened.process.kill_and_wait();
            return Err(reason);
        }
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
        let mut guard = slot.screen.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(open) = guard.as_ref() {
            if !open.alive() {
                clear_matching_child(&slot.active_child, &open.process);
                *guard = None;
                return Ok(None);
            }
        }
        let Some(open) = guard.as_mut() else {
            return Ok(None);
        };
        match read_state(open) {
            Ok(state) => Ok(Some(state)),
            Err(MpvError::Io(msg)) => {
                if !open.alive() {
                    let process = Arc::clone(&open.process);
                    clear_matching_child(&slot.active_child, &process);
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
    let close_gen = slot.open_generation.fetch_add(1, Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        slot.close_up_to(close_gen);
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
            subtitle_languages: None,
            audio_track: None,
            subtitle_track: None,
            subtitle_paths: Vec::new(),
        }
    }

    #[test]
    fn opens_with_the_tracks_chosen_on_the_page() {
        let mut req = request(false);
        req.audio_track = Some(2);
        req.subtitle_track = Some(5);
        let files = ["http://media.test/stream/sub/7/English.vtt".to_string()];
        let args = screen_args("http://media.test/stream", &files, "pipe", &req);
        assert!(args.contains(&"--aid=2".to_string()));
        assert!(args.contains(&"--sid=5".to_string()));
        assert!(args.contains(&format!("--sub-file={}", files[0])));
        assert_eq!(args.last().unwrap(), "http://media.test/stream");

        let props = reuse_properties(&req, &files);
        assert!(props.contains(&("options/sub-files", json!(files))));
        let next = reuse_properties(&request(false), &[]);
        assert!(next.contains(&("options/sub-files", json!([] as [String; 0]))));

        assert_eq!(load_command("u", &req)["options"], json!({ "aid": "2", "sid": "5" }));
        let plain = load_command("u", &request(false));
        assert_eq!(plain["options"], json!({ "aid": "auto", "sid": "auto" }));
    }

    #[test]
    fn keeps_the_viewers_setup_and_ends_with_the_stream() {
        let args = screen_args("http://media.test/stream", &[], "pipe", &request(false));
        assert!(args.contains(&"--input-ipc-server=pipe".to_string()));
        assert!(args.contains(&"--force-media-title=--script=evil.lua".to_string()));
        assert!(!args.iter().any(|a| a.starts_with("--no-config")));
        assert!(!args.contains(&"--no-resume-playback".to_string()));
        assert_eq!(args.last().unwrap(), "http://media.test/stream");

        let mut short_start = request(false);
        short_start.start_sec = 3;
        assert!(screen_args("http://media.test/stream", &[], "pipe", &short_start)
            .contains(&"--start=3".to_string()));

        let mut zero_start = request(false);
        zero_start.start_sec = 0;
        assert!(!screen_args("http://media.test/stream", &[], "pipe", &zero_start)
            .iter()
            .any(|a| a.starts_with("--start=")));
    }

    #[test]
    fn ignores_saved_positions_in_a_room() {
        let args = screen_args("http://media.test/stream", &[], "pipe", &request(true));
        assert!(args.contains(&"--no-resume-playback".to_string()));
        assert!(args.contains(&"--save-position-on-quit=no".to_string()));
    }

    #[test]
    fn forwards_paused_and_track_preferences_on_spawn() {
        let mut req = request(false);
        req.paused = Some(true);
        req.is_anime = false;
        req.subtitles_off = true;
        let args = screen_args("http://media.test/stream", &[], "pipe", &req);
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
        let props = reuse_properties(&req, &[]);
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

    struct BlockingPipe {
        release: mpsc::Receiver<()>,
    }

    impl Read for BlockingPipe {
        fn read(&mut self, _buf: &mut [u8]) -> std::io::Result<usize> {
            let _ = self.release.recv();
            Ok(0)
        }
    }

    impl Write for BlockingPipe {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            Ok(buf.len())
        }

        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    struct ScriptedPipe {
        responses: std::io::Cursor<Vec<u8>>,
    }

    impl Read for ScriptedPipe {
        fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
            self.responses.read(buf)
        }
    }

    impl Write for ScriptedPipe {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            Ok(buf.len())
        }

        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn ipc_worker_skips_events_and_times_out_on_blocked_pipe() {
        let payload = concat!(
            "{\"event\":\"file-loaded\"}\n",
            "{\"request_id\":1,\"error\":\"success\",\"data\":42.5}\n"
        );
        let mut reader = BufReader::new(Box::new(ScriptedPipe {
            responses: std::io::Cursor::new(payload.as_bytes().to_vec()),
        }) as Box<dyn Pipe>);
        let data = match send_ipc_command(&mut reader, 1, json!(["get_property", "time-pos"])) {
            Ok(v) => v,
            Err(e) => panic!("expected Ok, got {}", String::from(e)),
        };
        assert_eq!(data, json!(42.5));

        let (release_tx, release_rx) = mpsc::channel();
        let (ipc_tx, ipc_rx) = mpsc::channel();
        let worker = std::thread::spawn(move || {
            run_ipc_worker(
                BufReader::new(Box::new(BlockingPipe {
                    release: release_rx,
                }) as Box<dyn Pipe>),
                ipc_rx,
            );
        });
        let (reply_tx, reply_rx) = mpsc::channel();
        ipc_tx
            .send(IpcRequest {
                command: json!(["get_property", "time-pos"]),
                reply: reply_tx,
            })
            .unwrap();
        assert!(matches!(
            reply_rx.recv_timeout(Duration::from_millis(80)),
            Err(mpsc::RecvTimeoutError::Timeout)
        ));
        let _ = release_tx.send(());
        drop(ipc_tx);
        worker.join().unwrap();
    }

    #[test]
    fn abort_reason_detects_close_generation_and_shutdown() {
        let state = ScreenState::default();
        let gen = state.open_generation.load(Ordering::SeqCst);
        assert!(state.abort_reason(gen).is_none());

        state.open_generation.fetch_add(1, Ordering::SeqCst);
        assert_eq!(state.abort_reason(gen).as_deref(), Some("MPV was closed"));

        let next_gen = state.open_generation.load(Ordering::SeqCst);
        assert!(state.abort_reason(next_gen).is_none());

        state.shutting_down.store(true, Ordering::SeqCst);
        assert_eq!(
            state.abort_reason(next_gen).as_deref(),
            Some("The app is closing")
        );
    }

    fn spawn_dummy_child_process(generation: u64) -> Arc<ChildProcess> {
        #[cfg(windows)]
        let mut cmd = {
            let mut c = Command::new("ping");
            c.args(["-n", "30", "127.0.0.1"]);
            c
        };
        #[cfg(unix)]
        let mut cmd = {
            let mut c = Command::new("sleep");
            c.arg("30");
            c
        };
        let child = cmd
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("spawn dummy child process");
        Arc::new(ChildProcess {
            child: Mutex::new(child),
            generation: AtomicU64::new(generation),
            #[cfg(unix)]
            socket_path: std::env::temp_dir().join(format!(
                "yotsuba-mpv-test-{}-{generation}",
                std::process::id()
            )),
        })
    }

    #[test]
    fn stale_close_generation_does_not_kill_newer_process() {
        let state = ScreenState::default();
        let process = spawn_dummy_child_process(1);
        // Simulate reuse bumping generation to 2 after an earlier close incremented open_generation.
        process.set_generation(2);
        let pipe = Box::new(ScriptedPipe {
            responses: std::io::Cursor::new(Vec::new()),
        }) as Box<dyn Pipe>;
        *state.active_child.lock().unwrap() = Some(Arc::clone(&process));
        *state.screen.lock().unwrap() = Some(Screen::from_pipe(Arc::clone(&process), pipe));

        // Stale close_gen (1 < 2) must not touch the open screen or active child.
        state.close_up_to(1);
        assert!(state.screen.lock().unwrap().is_some());
        assert!(state.active_child.lock().unwrap().is_some());
        assert!(process.try_wait_alive());

        // Stale close_gen while screen lock is held (WouldBlock path) must not kill active_child.
        {
            let _guard = state.screen.lock().unwrap();
            state.close_up_to(1);
            assert!(state.active_child.lock().unwrap().is_some());
            assert!(process.try_wait_alive());
        }

        // Matching close_gen (2 <= 2) closes and kills the process.
        state.close_up_to(2);
        assert!(state.screen.lock().unwrap().is_none());
        assert!(state.active_child.lock().unwrap().is_none());
        assert!(!process.try_wait_alive());

        // Matching close_gen under WouldBlock (2 <= 3) kills active_child immediately.
        let process2 = spawn_dummy_child_process(2);
        *state.active_child.lock().unwrap() = Some(Arc::clone(&process2));
        {
            let _guard = state.screen.lock().unwrap();
            state.close_up_to(3);
            assert!(state.active_child.lock().unwrap().is_none());
            assert!(!process2.try_wait_alive());
        }
    }
}
