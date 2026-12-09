use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const SERVER_ADDR: &str = "127.0.0.1:5175";
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn is_server_listening() -> bool {
    let Ok(addr) = SERVER_ADDR.parse::<SocketAddr>() else {
        return false;
    };
    TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
}

fn resolve_node_binary() -> String {
    let custom = r"C:\Tools\nodejs\node.exe";
    if Path::new(custom).exists() {
        return custom.to_string();
    }
    "node".to_string()
}

fn resolve_project_root() -> Option<std::path::PathBuf> {
    if let Ok(cwd) = std::env::current_dir() {
        if cwd.join("dist-server").join("index.js").exists() {
            return Some(cwd);
        }
        if let Some(parent) = cwd.parent() {
            if parent.join("dist-server").join("index.js").exists() {
                return Some(parent.to_path_buf());
            }
        }
    }
    let fallback = Path::new(r"C:\media-server\Mieru-Stream");
    if fallback.join("dist-server").join("index.js").exists() {
        return Some(fallback.to_path_buf());
    }
    None
}

/// Ensures the local Mieru Stream Node server on :5175 is reachable before showing UI.
pub fn ensure_local_server() {
    if is_server_listening() {
        return;
    }
    let Some(root) = resolve_project_root() else {
        return;
    };

    let node_bin = resolve_node_binary();
    let mut cmd = Command::new(node_bin);
    cmd.arg(root.join("dist-server").join("index.js"))
        .current_dir(&root)
        .env("PORT", "5175")
        .env("HOST", "0.0.0.0")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    if cmd.spawn().is_ok() {
        let deadline = Instant::now() + Duration::from_secs(4);
        while Instant::now() < deadline {
            if is_server_listening() {
                return;
            }
            std::thread::sleep(Duration::from_millis(120));
        }
    }
}
