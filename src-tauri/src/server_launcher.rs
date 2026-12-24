use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

use crate::external_players::leave_bundle;

const SERVER_PORT: u16 = 5175;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn probe_host(host: &str) -> String {
    match host.trim() {
        "0.0.0.0" => "127.0.0.1".to_string(),
        "::" | "[::]" => "::1".to_string(),
        other => other
            .trim_start_matches('[')
            .trim_end_matches(']')
            .to_string(),
    }
}

fn is_server_listening(host: &str) -> bool {
    let target = probe_host(host);
    let Ok(addrs) = (target.as_str(), SERVER_PORT).to_socket_addrs() else {
        return false;
    };
    addrs
        .into_iter()
        .any(|addr| TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok())
}

fn resolve_node_binary() -> String {
    if let Ok(custom) = std::env::var("YOTSUBA_NODE_PATH") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() && PathBuf::from(trimmed).exists() {
            return trimmed.to_string();
        }
    }
    "node".to_string()
}

fn is_yotsuba_project_root(dir: &Path) -> bool {
    if !dir.join("dist-server").join("index.js").is_file() {
        return false;
    }
    let Ok(raw) = std::fs::read_to_string(dir.join("package.json")) else {
        return false;
    };
    serde_json::from_str::<serde_json::Value>(&raw)
        .ok()
        .and_then(|v| v.get("name")?.as_str().map(|n| n == "yotsuba-clover"))
        .unwrap_or(false)
}

fn resolve_project_root_from(
    autostart_dir: Option<&str>,
    cwd: Option<&Path>,
    exe_dir: Option<&Path>,
    allow_cwd: bool,
) -> Option<PathBuf> {
    if let Some(custom) = autostart_dir.map(str::trim).filter(|s| !s.is_empty()) {
        let dir = PathBuf::from(custom);
        return is_yotsuba_project_root(&dir).then_some(dir);
    }
    if allow_cwd {
        if let Some(cwd) = cwd {
            if is_yotsuba_project_root(cwd) {
                return Some(cwd.to_path_buf());
            }
            if let Some(parent) = cwd.parent() {
                if is_yotsuba_project_root(parent) {
                    return Some(parent.to_path_buf());
                }
            }
        }
    }
    if let Some(dir) = exe_dir {
        if is_yotsuba_project_root(dir) {
            return Some(dir.to_path_buf());
        }
    }
    None
}

fn resolve_project_root() -> Option<PathBuf> {
    let autostart = std::env::var("YOTSUBA_AUTOSTART_DIR").ok();
    let cwd = std::env::current_dir().ok();
    let exe = std::env::current_exe().ok();
    let exe_dir = exe.as_deref().and_then(Path::parent);
    resolve_project_root_from(
        autostart.as_deref(),
        cwd.as_deref(),
        exe_dir,
        cfg!(debug_assertions),
    )
}

fn resolve_bind_host(env_host: Option<&str>) -> String {
    match env_host.map(str::trim).filter(|h| !h.is_empty()) {
        Some(host) => host.to_string(),
        None => "127.0.0.1".to_string(),
    }
}

/// If running on a host with the built Yotsuba Clover Node server next to the app,
/// auto-start it on :5175. On remote client PCs this is a fast no-op.
pub fn ensure_local_server() {
    let Some(root) = resolve_project_root() else {
        return;
    };
    let host = resolve_bind_host(std::env::var("HOST").ok().as_deref());
    if is_server_listening(&host) {
        return;
    }

    let node_bin = resolve_node_binary();
    let mut cmd = Command::new(node_bin);
    leave_bundle(&mut cmd);
    cmd.arg(root.join("dist-server").join("index.js"))
        .current_dir(&root)
        .env("PORT", SERVER_PORT.to_string())
        .env("HOST", &host)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    if let Ok(mut child) = cmd.spawn() {
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        let deadline = Instant::now() + Duration::from_secs(4);
        while Instant::now() < deadline {
            if is_server_listening(&host) {
                return;
            }
            std::thread::sleep(Duration::from_millis(120));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "yotsuba-launcher-{label}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_server_fixture(dir: &Path, package_name: &str) {
        std::fs::create_dir_all(dir.join("dist-server")).unwrap();
        std::fs::write(dir.join("dist-server").join("index.js"), "").unwrap();
        std::fs::write(
            dir.join("package.json"),
            format!(r#"{{"name":"{package_name}"}}"#),
        )
        .unwrap();
    }

    #[test]
    fn defaults_host_to_loopback_unless_configured() {
        assert_eq!(resolve_bind_host(None), "127.0.0.1");
        assert_eq!(resolve_bind_host(Some("")), "127.0.0.1");
        assert_eq!(resolve_bind_host(Some("   ")), "127.0.0.1");
        assert_eq!(resolve_bind_host(Some("0.0.0.0")), "0.0.0.0");
        assert_eq!(resolve_bind_host(Some(" 100.64.0.1 ")), "100.64.0.1");
    }

    #[test]
    fn maps_wildcard_hosts_for_readiness_probe() {
        assert_eq!(probe_host("0.0.0.0"), "127.0.0.1");
        assert_eq!(probe_host("::"), "::1");
        assert_eq!(probe_host("[::]"), "::1");
        assert_eq!(probe_host(" 100.64.0.1 "), "100.64.0.1");
    }

    #[test]
    fn verifies_package_name_and_respects_release_root_restriction() {
        let cwd = make_temp_dir("cwd");
        let exe = make_temp_dir("exe");
        let wrong = make_temp_dir("wrong");
        write_server_fixture(&cwd, "yotsuba-clover");
        write_server_fixture(&exe, "yotsuba-clover");
        write_server_fixture(&wrong, "other-app");

        assert_eq!(
            resolve_project_root_from(None, Some(&cwd), Some(&exe), false),
            Some(exe.clone())
        );
        assert_eq!(
            resolve_project_root_from(None, Some(&cwd), Some(&exe), true),
            Some(cwd.clone())
        );
        assert_eq!(
            resolve_project_root_from(Some(wrong.to_str().unwrap()), Some(&cwd), Some(&exe), true),
            None
        );
        assert!(!is_yotsuba_project_root(&wrong));

        std::fs::remove_dir_all(cwd).unwrap();
        std::fs::remove_dir_all(exe).unwrap();
        std::fs::remove_dir_all(wrong).unwrap();
    }
}
