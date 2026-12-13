//! Launches MPV and Syncplay on the viewer's own machine.
//!
//! The page comes from whichever server the viewer connected to, so it is never trusted with a
//! program path. Programs are found on this machine or picked in a native dialog, and the page can
//! only ask for one of them to open a stream from its own server.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Url, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const SETTINGS_FILE: &str = "external-players.json";
const STREAM_PREFIX: &str = "/api/playback/native-stream/";

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Player {
    Mpv,
    Syncplay,
}

impl Player {
    fn label(self) -> &'static str {
        match self {
            Player::Mpv => "MPV",
            Player::Syncplay => "Syncplay",
        }
    }

    fn file_name(self) -> &'static str {
        match (self, cfg!(windows)) {
            (Player::Mpv, true) => "mpv.exe",
            (Player::Mpv, false) => "mpv",
            (Player::Syncplay, true) => "Syncplay.exe",
            (Player::Syncplay, false) => "syncplay",
        }
    }
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct SavedPlayers {
    mpv: Option<PathBuf>,
    syncplay: Option<PathBuf>,
}

impl SavedPlayers {
    fn slot(&mut self, player: Player) -> &mut Option<PathBuf> {
        match player {
            Player::Mpv => &mut self.mpv,
            Player::Syncplay => &mut self.syncplay,
        }
    }
}

/// File names only, so the page never learns where programs live on this machine.
#[derive(Serialize)]
pub struct AvailablePlayers {
    mpv: Option<String>,
    syncplay: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchRequest {
    player: Player,
    stream_path: String,
    title: String,
    start_sec: u32,
    room: Option<SyncplayRoom>,
}

#[derive(Deserialize)]
pub struct SyncplayRoom {
    server: String,
    name: String,
    username: String,
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join(SETTINGS_FILE))
}

fn load_saved(app: &AppHandle) -> SavedPlayers {
    settings_path(app)
        .ok()
        .and_then(|path| std::fs::read_to_string(path).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn store_saved(app: &AppHandle, saved: &SavedPlayers) -> Result<(), String> {
    let path = settings_path(app)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(saved).map_err(|e| e.to_string())?;
    std::fs::write(path, text).map_err(|e| e.to_string())
}

fn is_program(path: &Path) -> bool {
    let right_type = !cfg!(windows)
        || path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"));
    path.is_absolute() && right_type && path.is_file()
}

/// PATH plus the usual install folders, since desktop apps often get a shorter PATH than a shell.
fn search_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|value| std::env::split_paths(&value).collect())
        .unwrap_or_default();
    if cfg!(windows) {
        for key in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(root) = std::env::var_os(key) {
                let root = PathBuf::from(root);
                dirs.push(root.join("mpv"));
                dirs.push(root.join("Syncplay"));
            }
        }
    } else {
        dirs.extend(["/usr/bin", "/usr/local/bin", "/opt/homebrew/bin"].map(PathBuf::from));
    }
    dirs
}

fn find_in(dirs: &[PathBuf], file_name: &str) -> Option<PathBuf> {
    dirs.iter()
        .map(|dir| dir.join(file_name))
        .find(|path| is_program(path))
}

fn resolve(saved: &mut SavedPlayers, player: Player) -> Option<PathBuf> {
    saved
        .slot(player)
        .take()
        .filter(|path| is_program(path))
        .or_else(|| find_in(&search_dirs(), player.file_name()))
}

fn available(app: &AppHandle) -> AvailablePlayers {
    let mut saved = load_saved(app);
    let mut name = |player| {
        resolve(&mut saved, player)
            .and_then(|path| path.file_name().map(|n| n.to_string_lossy().into_owned()))
    };
    AvailablePlayers {
        mpv: name(Player::Mpv),
        syncplay: name(Player::Syncplay),
    }
}

/// Only streams served by the page's own server can be opened.
fn stream_url(page: &Url, stream_path: &str) -> Result<Url, String> {
    let url = page.join(stream_path).map_err(|e| e.to_string())?;
    let is_web = matches!(url.scheme(), "http" | "https");
    if !is_web || url.origin() != page.origin() || !url.path().starts_with(STREAM_PREFIX) {
        return Err("Invalid stream address".into());
    }
    Ok(url)
}

fn mpv_args(url: &Url, title: &str, start_sec: u32) -> Vec<String> {
    let mut args = vec![
        format!("--force-media-title={title}"),
        "--slang=en,eng,enUS".into(),
        "--sub-visibility=yes".into(),
        "--alang=jpn,ja,jp,en,eng".into(),
    ];
    if start_sec > 5 {
        args.push(format!("--start={start_sec}"));
    }
    args.push("--".into());
    args.push(url.to_string());
    args
}

/// Values use the `--key=value` form so a name or room starting with a dash stays a value.
fn syncplay_args(url: &Url, room: &SyncplayRoom, mpv: Option<&Path>) -> Vec<String> {
    let mut args = vec![
        "--no-gui".into(),
        format!("--host={}", room.server),
        format!("--name={}", room.username),
        format!("--room={}", room.name),
    ];
    if let Some(path) = mpv {
        args.push(format!("--player-path={}", path.display()));
    }
    args.extend([
        "--".into(),
        url.to_string(),
        "--slang=en,eng".into(),
        "--sub-visibility=yes".into(),
    ]);
    args
}

/// Drops the parts of a path list that point into the app's own bundle.
fn without_bundle(value: &str, bundle: &str) -> String {
    let kept: Vec<&str> = value
        .split(':')
        .filter(|part| !part.starts_with(bundle))
        .collect();
    kept.join(":")
}

/// An AppImage points libraries and plugins at its own copies, which other programs cannot use.
fn leave_bundle(command: &mut Command) {
    let bundle = std::env::var("APPDIR").unwrap_or_default();
    if !cfg!(target_os = "linux") || bundle.is_empty() {
        return;
    }
    for (key, value) in std::env::vars_os() {
        let Some(value) = value.to_str().filter(|value| value.contains(&bundle)) else {
            continue;
        };
        match without_bundle(value, &bundle) {
            rest if rest.is_empty() => command.env_remove(&key),
            rest => command.env(&key, rest),
        };
    }
}

fn spawn_detached(program: &Path, args: &[String]) -> Result<(), String> {
    let mut command = Command::new(program);
    leave_bundle(&mut command);
    let mut child = command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    // Collect the exit status so closed players do not linger as zombies on Unix
    std::thread::spawn(move || child.wait());
    Ok(())
}

#[tauri::command]
pub async fn external_players(app: AppHandle) -> AvailablePlayers {
    available(&app)
}

#[tauri::command]
pub async fn choose_external_player(
    app: AppHandle,
    window: WebviewWindow,
    player: Player,
) -> Result<AvailablePlayers, String> {
    let mut dialog = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_title(format!("Choose {}", player.label()));
    if cfg!(windows) {
        dialog = dialog.add_filter("Programs", &["exe"]);
    }

    if let Some(picked) = dialog.blocking_pick_file() {
        let path = picked.into_path().map_err(|e| e.to_string())?;
        if !is_program(&path) {
            return Err("That file is not a program".into());
        }
        let mut saved = load_saved(&app);
        *saved.slot(player) = Some(path);
        store_saved(&app, &saved)?;
    }
    Ok(available(&app))
}

#[tauri::command]
pub async fn launch_external_player(
    app: AppHandle,
    window: WebviewWindow,
    request: LaunchRequest,
) -> Result<(), String> {
    let page = window.url().map_err(|e| e.to_string())?;
    let url = stream_url(&page, &request.stream_path)?;

    let mut saved = load_saved(&app);
    let program = resolve(&mut saved, request.player)
        .ok_or_else(|| format!("{} was not found on this computer", request.player.label()))?;
    let args = match request.player {
        Player::Mpv => mpv_args(&url, &request.title, request.start_sec),
        Player::Syncplay => {
            let room = request.room.as_ref().ok_or("Syncplay room is missing")?;
            syncplay_args(&url, room, resolve(&mut saved, Player::Mpv).as_deref())
        }
    };
    spawn_detached(&program, &args)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page() -> Url {
        Url::parse("http://media.test:5175/").unwrap()
    }

    #[test]
    fn opens_streams_from_the_current_server_only() {
        let ok = stream_url(&page(), "/api/playback/native-stream/abc").unwrap();
        assert_eq!(
            ok.as_str(),
            "http://media.test:5175/api/playback/native-stream/abc"
        );
        for bad in [
            "http://evil.test/api/playback/native-stream/abc",
            "//evil.test/api/playback/native-stream/abc",
            "file:///api/playback/native-stream/abc",
            "/api/playback/native-stream/../../users",
            "/api/users",
            "--script=evil.lua",
        ] {
            assert!(stream_url(&page(), bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn rejects_pages_that_are_not_web_pages() {
        let local = Url::parse("tauri://localhost/index.html").unwrap();
        assert!(stream_url(&local, "/api/playback/native-stream/abc").is_err());
    }

    #[test]
    fn mpv_resumes_and_keeps_the_stream_last() {
        let url = stream_url(&page(), "/api/playback/native-stream/abc").unwrap();
        let args = mpv_args(&url, "--script=evil.lua", 90);
        assert_eq!(args[0], "--force-media-title=--script=evil.lua");
        assert!(args.contains(&"--start=90".to_string()));
        assert_eq!(args[args.len() - 2..], ["--".to_string(), url.to_string()]);
        assert!(!mpv_args(&url, "x", 3)
            .iter()
            .any(|a| a.starts_with("--start")));
    }

    #[test]
    fn syncplay_values_cannot_become_options() {
        let url = stream_url(&page(), "/api/playback/native-stream/abc").unwrap();
        let room = SyncplayRoom {
            server: "syncplay.test:8999".into(),
            name: "--player-path=evil".into(),
            username: "Mika".into(),
        };
        let args = syncplay_args(&url, &room, None);
        assert!(args.contains(&"--room=--player-path=evil".to_string()));
        assert!(!args.iter().any(|a| a.starts_with("--player-path")));
    }

    #[test]
    fn players_do_not_use_bundled_libraries() {
        let bundle = "/tmp/.mount_Yotsuba";
        assert_eq!(
            without_bundle("/tmp/.mount_Yotsuba/usr/lib:/usr/lib", bundle),
            "/usr/lib"
        );
        assert_eq!(without_bundle("/tmp/.mount_Yotsuba/usr/lib", bundle), "");
    }

    #[test]
    fn finds_programs_in_absolute_folders_only() {
        let dir = std::env::temp_dir().join(format!("yotsuba-players-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let name = Player::Mpv.file_name();
        std::fs::write(dir.join(name), "").unwrap();

        let found = find_in(&[PathBuf::from("."), dir.clone()], name);
        assert_eq!(found, Some(dir.join(name)));
        assert!(!is_program(Path::new(name)));
        assert!(find_in(std::slice::from_ref(&dir), "missing.exe").is_none());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
