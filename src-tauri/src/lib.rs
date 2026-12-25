mod external_players;
mod mpv_screen;
mod screenshots;
mod server_launcher;
mod updates;

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::{AppHandle, Manager, State, Url, WebviewWindow};

const SERVER_ORIGIN_FILE: &str = "server-origin.txt";
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Default)]
struct ServerOrigin(Mutex<Option<String>>);

#[derive(Debug, PartialEq, Eq)]
enum PopupAction {
    Allow,
    OpenExternal,
    Deny,
}

fn origin_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(dir.join(SERVER_ORIGIN_FILE))
}

fn load_saved_origin(app: &AppHandle) -> Option<String> {
    let text = std::fs::read_to_string(origin_file_path(app).ok()?).ok()?;
    parse_server_origin(&text).ok()
}

fn store_saved_origin(app: &AppHandle, origin: &str) -> Result<(), String> {
    let path = origin_file_path(app)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, origin).map_err(|e| e.to_string())
}

fn is_launcher_url(url: &Url) -> bool {
    if url.port().is_some() {
        return false;
    }
    #[cfg(windows)]
    {
        matches!(
            (url.scheme(), url.host_str()),
            ("http", Some("tauri.localhost"))
        )
    }
    #[cfg(not(windows))]
    {
        matches!((url.scheme(), url.host_str()), ("tauri", Some("localhost")))
    }
}

fn is_valid_external_url(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.host_str().is_some()
        && url.username().is_empty()
        && url.password().is_none()
}

fn is_syncplay_popout_url(url: &Url, allowed_origin: Option<&str>) -> bool {
    is_valid_external_url(url)
        && allowed_origin.is_some_and(|origin| url.origin().ascii_serialization() == origin)
        && url
            .query_pairs()
            .any(|(key, value)| key == "popout" && value == "syncplay-chat")
}

fn classify_new_window(url: &Url, allowed_origin: Option<&str>) -> PopupAction {
    if is_syncplay_popout_url(url, allowed_origin) {
        PopupAction::Allow
    } else if is_valid_external_url(url) {
        PopupAction::OpenExternal
    } else {
        PopupAction::Deny
    }
}

fn open_external_url(url: &Url) {
    let target = url.as_str();
    #[cfg(windows)]
    let mut cmd = {
        use std::os::windows::process::CommandExt;
        let mut c = std::process::Command::new("rundll32.exe");
        c.args(["url.dll,FileProtocolHandler", target])
            .creation_flags(CREATE_NO_WINDOW);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(target);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(target);
        external_players::leave_bundle(&mut c);
        c
    };
    cmd.stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    if let Ok(mut child) = cmd.spawn() {
        std::thread::spawn(move || {
            let _ = child.wait();
        });
    }
}

fn parse_server_origin(raw: &str) -> Result<String, String> {
    let parsed = Url::parse(raw.trim()).map_err(|e| e.to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
        return Err("Server address must be an http or https URL".into());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Server address cannot contain credentials".into());
    }
    Ok(parsed.origin().ascii_serialization())
}

fn is_navigation_allowed(url: &Url, allowed_origin: Option<&str>) -> bool {
    if is_launcher_url(url) {
        return true;
    }
    if !matches!(url.scheme(), "http" | "https") {
        return false;
    }
    if allowed_origin.is_some_and(|origin| url.origin().ascii_serialization() == origin) {
        return true;
    }
    cfg!(debug_assertions)
        && url.scheme() == "http"
        && matches!(url.host_str(), Some("127.0.0.1" | "localhost"))
        && url.port() == Some(5175)
}

#[tauri::command]
fn open_server_picker(window: WebviewWindow) -> Result<(), String> {
    #[cfg(windows)]
    let url_str = "http://tauri.localhost/index.html?switch=1";
    #[cfg(not(windows))]
    let url_str = "tauri://localhost/index.html?switch=1";

    let parsed = Url::parse(url_str).map_err(|e| e.to_string())?;
    window.navigate(parsed).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_server_origin(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, ServerOrigin>,
    url: String,
) -> Result<(), String> {
    let page = window.url().map_err(|e| e.to_string())?;
    if !is_launcher_url(&page) {
        return Err("Only the server picker can change the server address".into());
    }
    let origin = parse_server_origin(&url)?;
    store_saved_origin(&app, &origin)?;
    *state.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(origin);
    Ok(())
}

pub fn run() {
    // On the homeserver host, auto-start the local Node server on :5175 if stopped.
    // On remote friends' PCs this is an instant no-op (<1ms).
    server_launcher::ensure_local_server();

    let nav_guard = tauri::plugin::Builder::<tauri::Wry>::new("nav-guard")
        .on_navigation(|webview, url| {
            let state = webview.app_handle().state::<ServerOrigin>();
            let allowed = state.0.lock().unwrap_or_else(|e| e.into_inner());
            is_navigation_allowed(url, allowed.as_deref())
        })
        .build();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(nav_guard)
        .manage(ServerOrigin::default())
        .manage(mpv_screen::MpvScreen::default())
        .setup(|app| {
            if let Some(origin) = load_saved_origin(app.handle()) {
                let state = app.state::<ServerOrigin>();
                *state.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(origin);
            }
            let popup_handle = app.handle().clone();
            let window_config = app
                .config()
                .app
                .windows
                .first()
                .cloned()
                .ok_or("Missing main window configuration")?;
            tauri::WebviewWindowBuilder::from_config(app.handle(), &window_config)?
                .on_new_window(move |url, _features| {
                    let state = popup_handle.state::<ServerOrigin>();
                    let allowed = state.0.lock().unwrap_or_else(|e| e.into_inner());
                    match classify_new_window(&url, allowed.as_deref()) {
                        PopupAction::Allow => tauri::webview::NewWindowResponse::Allow,
                        PopupAction::OpenExternal => {
                            drop(allowed);
                            open_external_url(&url);
                            tauri::webview::NewWindowResponse::Deny
                        }
                        PopupAction::Deny => tauri::webview::NewWindowResponse::Deny,
                    }
                })
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_server_picker,
            set_server_origin,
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
            screenshots::save_screenshot,
            updates::app_version,
            updates::check_for_update,
            updates::install_update
        ])
        .build(tauri::generate_context!())
        .expect("error while building Yotsuba Clover desktop")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                mpv_screen::shutdown_on_exit(app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_launcher_origins() {
        #[cfg(windows)]
        {
            assert!(is_launcher_url(
                &Url::parse("http://tauri.localhost/index.html?switch=1").unwrap()
            ));
            assert!(!is_launcher_url(
                &Url::parse("https://tauri.localhost/index.html").unwrap()
            ));
            assert!(!is_launcher_url(
                &Url::parse("tauri://localhost/index.html").unwrap()
            ));
            assert!(!is_launcher_url(
                &Url::parse("http://tauri.localhost:8888/index.html").unwrap()
            ));
        }
        #[cfg(not(windows))]
        {
            assert!(is_launcher_url(
                &Url::parse("tauri://localhost/index.html?switch=1").unwrap()
            ));
            assert!(!is_launcher_url(
                &Url::parse("http://tauri.localhost/index.html").unwrap()
            ));
            assert!(!is_launcher_url(
                &Url::parse("https://tauri.localhost/index.html").unwrap()
            ));
            assert!(!is_launcher_url(
                &Url::parse("tauri://localhost:8888/index.html").unwrap()
            ));
        }
        assert!(!is_launcher_url(
            &Url::parse("http://evil.test/index.html").unwrap()
        ));
    }

    #[test]
    fn validates_and_normalizes_server_origin() {
        assert_eq!(
            parse_server_origin("http://100.64.0.10:5175/some/path").unwrap(),
            "http://100.64.0.10:5175"
        );
        assert_eq!(
            parse_server_origin("https://clover.example.com/").unwrap(),
            "https://clover.example.com"
        );
        assert!(parse_server_origin("file:///etc/passwd").is_err());
        assert!(parse_server_origin("javascript:alert(1)").is_err());
        assert!(parse_server_origin("http://user:pass@127.0.0.1:5175").is_err());
    }

    #[test]
    fn restricts_navigation_to_launcher_and_saved_origin() {
        let saved = Some("http://100.64.0.10:5175");
        #[cfg(windows)]
        let launcher = "http://tauri.localhost/index.html?switch=1";
        #[cfg(not(windows))]
        let launcher = "tauri://localhost/index.html?switch=1";
        assert!(is_navigation_allowed(
            &Url::parse(launcher).unwrap(),
            saved
        ));
        assert!(is_navigation_allowed(
            &Url::parse("http://100.64.0.10:5175/watch/123").unwrap(),
            saved
        ));
        assert!(!is_navigation_allowed(
            &Url::parse("http://100.64.0.10:9999/").unwrap(),
            saved
        ));
        assert!(!is_navigation_allowed(
            &Url::parse("https://evil.test/").unwrap(),
            saved
        ));
        assert!(!is_navigation_allowed(
            &Url::parse("file:///C:/Windows/System32").unwrap(),
            saved
        ));
    }

    #[test]
    fn classifies_new_window_requests() {
        let saved = Some("http://100.64.0.10:5175");
        assert_eq!(
            classify_new_window(
                &Url::parse("http://100.64.0.10:5175/?popout=syncplay-chat").unwrap(),
                saved
            ),
            PopupAction::Allow
        );
        assert_eq!(
            classify_new_window(
                &Url::parse("http://100.64.0.10:5175/?other=1").unwrap(),
                saved
            ),
            PopupAction::OpenExternal
        );
        assert_eq!(
            classify_new_window(
                &Url::parse("https://anilist.co/api/v2/oauth/authorize?popout=syncplay-chat")
                    .unwrap(),
                saved
            ),
            PopupAction::OpenExternal
        );
        assert_eq!(
            classify_new_window(
                &Url::parse("http://100.64.0.10:5175/?popout=syncplay-chat").unwrap(),
                None
            ),
            PopupAction::OpenExternal
        );
        assert_eq!(
            classify_new_window(
                &Url::parse("http://user:pass@100.64.0.10:5175/?popout=syncplay-chat").unwrap(),
                saved
            ),
            PopupAction::Deny
        );
        assert_eq!(
            classify_new_window(&Url::parse("javascript:alert(1)").unwrap(), saved),
            PopupAction::Deny
        );
        assert_eq!(
            classify_new_window(&Url::parse("file:///etc/passwd").unwrap(), saved),
            PopupAction::Deny
        );
    }
}
