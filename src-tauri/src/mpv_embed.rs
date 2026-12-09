use serde_json::{json, Value};
use std::fs::{File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
use windows_sys::Win32::Foundation::{HWND, RECT};
#[cfg(windows)]
use windows_sys::Win32::Graphics::Gdi::CreateSolidBrush;
#[cfg(windows)]
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
#[cfg(windows)]
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, GetClientRect, RegisterClassW, SetWindowPos, ShowWindow,
    CS_HREDRAW, CS_VREDRAW, HWND_BOTTOM, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
    SW_HIDE, SW_SHOWNA, WNDCLASSW, WS_CHILD, WS_CLIPCHILDREN, WS_CLIPSIBLINGS, WS_VISIBLE,
};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const DEFAULT_MPV_PATH: &str = r"C:\Tools\MPV\mpv.exe";

pub struct MpvManager {
    parent_hwnd: isize,
    backdrop_hwnd: isize,
    mpv_hwnd: isize,
    child: Option<Child>,
    ipc_writer: Option<File>,
    pipe_path: String,
    visible: bool,
}

impl Default for MpvManager {
    fn default() -> Self {
        Self {
            parent_hwnd: 0,
            backdrop_hwnd: 0,
            mpv_hwnd: 0,
            child: None,
            ipc_writer: None,
            pipe_path: format!(r"\\.\pipe\mieru-mpv-{}", std::process::id()),
            visible: false,
        }
    }
}

#[cfg(windows)]
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
unsafe fn register_bg_class(class_name: &str, color_ref: u32) {
    let hinstance = GetModuleHandleW(std::ptr::null());
    let name_w = wide(class_name);
    let wc = WNDCLASSW {
        style: CS_HREDRAW | CS_VREDRAW,
        lpfnWndProc: Some(DefWindowProcW),
        cbClsExtra: 0,
        cbWndExtra: 0,
        hInstance: hinstance,
        hIcon: std::ptr::null_mut(),
        hCursor: std::ptr::null_mut(),
        hbrBackground: CreateSolidBrush(color_ref),
        lpszMenuName: std::ptr::null(),
        lpszClassName: name_w.as_ptr(),
    };
    RegisterClassW(&wc);
}

impl MpvManager {
    #[cfg(windows)]
    pub fn attach_parent(&mut self, parent_hwnd: isize) {
        if self.parent_hwnd == parent_hwnd && self.mpv_hwnd != 0 {
            return;
        }
        self.parent_hwnd = parent_hwnd;

        unsafe {
            let parent = parent_hwnd as HWND;
            let hinstance = GetModuleHandleW(std::ptr::null());

            // Layer 0: pure #08080b obsidian backdrop (Win32 COLORREF is 0x00BBGGRR -> 0x000B0808)
            register_bg_class("MieruObsidianBackdrop", 0x000B_0808);
            register_bg_class("MieruMpvHost", 0x0000_0000);

            let mut rect = RECT {
                left: 0,
                top: 0,
                right: 1280,
                bottom: 720,
            };
            GetClientRect(parent, &mut rect);

            let bg_class = wide("MieruObsidianBackdrop");
            let bg_hwnd = CreateWindowExW(
                0,
                bg_class.as_ptr(),
                std::ptr::null(),
                WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS,
                0,
                0,
                rect.right - rect.left,
                rect.bottom - rect.top,
                parent,
                std::ptr::null_mut(),
                hinstance,
                std::ptr::null(),
            );

            let mpv_class = wide("MieruMpvHost");
            let mpv_hwnd = CreateWindowExW(
                0,
                mpv_class.as_ptr(),
                std::ptr::null(),
                WS_CHILD | WS_CLIPSIBLINGS | WS_CLIPCHILDREN,
                0,
                0,
                1,
                1,
                parent,
                std::ptr::null_mut(),
                hinstance,
                std::ptr::null(),
            );

            // Place mpv host directly behind WebView2, and obsidian backdrop at the very bottom
            SetWindowPos(
                mpv_hwnd,
                HWND_BOTTOM,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
            SetWindowPos(
                bg_hwnd,
                HWND_BOTTOM,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );

            self.backdrop_hwnd = bg_hwnd as isize;
            self.mpv_hwnd = mpv_hwnd as isize;
        }
    }

    #[cfg(not(windows))]
    pub fn attach_parent(&mut self, _parent_hwnd: isize) {}

    #[cfg(windows)]
    pub fn sync_backdrop_size(&self) {
        if self.parent_hwnd == 0 || self.backdrop_hwnd == 0 {
            return;
        }
        unsafe {
            let mut rect = RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            };
            if GetClientRect(self.parent_hwnd as HWND, &mut rect) != 0 {
                SetWindowPos(
                    self.backdrop_hwnd as HWND,
                    HWND_BOTTOM,
                    0,
                    0,
                    rect.right - rect.left,
                    rect.bottom - rect.top,
                    SWP_NOACTIVATE,
                );
            }
        }
    }

    #[cfg(not(windows))]
    pub fn sync_backdrop_size(&self) {}

    #[cfg(windows)]
    pub fn set_bounds(&mut self, x: i32, y: i32, width: i32, height: i32) {
        if self.mpv_hwnd == 0 {
            return;
        }
        self.sync_backdrop_size();
        let w = width.max(1);
        let h = height.max(1);
        unsafe {
            SetWindowPos(
                self.mpv_hwnd as HWND,
                HWND_BOTTOM,
                x,
                y,
                w,
                h,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
            if self.backdrop_hwnd != 0 {
                SetWindowPos(
                    self.backdrop_hwnd as HWND,
                    HWND_BOTTOM,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                );
            }
            ShowWindow(self.mpv_hwnd as HWND, SW_SHOWNA);
        }
        self.visible = true;
    }

    #[cfg(not(windows))]
    pub fn set_bounds(&mut self, _x: i32, _y: i32, _width: i32, _height: i32) {}

    #[cfg(windows)]
    pub fn hide(&mut self) {
        if self.mpv_hwnd != 0 {
            unsafe {
                ShowWindow(self.mpv_hwnd as HWND, SW_HIDE);
            }
        }
        self.visible = false;
    }

    #[cfg(not(windows))]
    pub fn hide(&mut self) {
        self.visible = false;
    }

    fn resolve_mpv_exe(custom_path: Option<&str>) -> String {
        if let Some(p) = custom_path {
            let trimmed = p.trim();
            if !trimmed.is_empty() && Path::new(trimmed).exists() {
                return trimmed.to_string();
            }
        }
        if Path::new(DEFAULT_MPV_PATH).exists() {
            return DEFAULT_MPV_PATH.to_string();
        }
        "mpv.exe".to_string()
    }

    pub fn ensure_started(
        &mut self,
        app: &AppHandle,
        custom_mpv_path: Option<&str>,
    ) -> Result<(), String> {
        if self.ipc_writer.is_some() {
            if let Some(child) = self.child.as_mut() {
                if child.try_wait().ok().flatten().is_none() {
                    return Ok(());
                }
            }
        }

        if self.mpv_hwnd == 0 {
            return Err("MPV host window not attached".to_string());
        }

        let mpv_exe = Self::resolve_mpv_exe(custom_mpv_path);
        let mut cmd = Command::new(&mpv_exe);
        cmd.args([
            &format!("--wid={}", self.mpv_hwnd),
            &format!("--input-ipc-server={}", self.pipe_path),
            "--vo=gpu-next",
            "--hwdec=auto-safe",
            "--osc=no",
            "--osd-level=0",
            "--no-border",
            "--idle=yes",
            "--keep-open=yes",
            "--force-window=yes",
            "--cache=yes",
            "--demuxer-max-bytes=150MiB",
            "--demuxer-readahead-secs=30",
            "--sub-auto=fuzzy",
            "--slang=en,eng",
            "--alang=jpn,ja,en,eng",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let child = cmd
            .spawn()
            .map_err(|e| format!("Failed to spawn mpv ({mpv_exe}): {e}"))?;
        self.child = Some(child);

        // Wait up to 3.5s for mpv's Named Pipe IPC server to come online
        let deadline = Instant::now() + Duration::from_millis(3500);
        let pipe_file = loop {
            match OpenOptions::new().read(true).write(true).open(&self.pipe_path) {
                Ok(f) => break f,
                Err(_) if Instant::now() < deadline => {
                    std::thread::sleep(Duration::from_millis(40));
                }
                Err(e) => {
                    return Err(format!("Timed out connecting to mpv IPC pipe: {e}"));
                }
            }
        };

        let reader_file = pipe_file
            .try_clone()
            .map_err(|e| format!("Failed to clone mpv IPC handle: {e}"))?;
        self.ipc_writer = Some(pipe_file);

        // Subscribe to real-time playback properties
        let observed = [
            (1, "time-pos"),
            (2, "duration"),
            (3, "pause"),
            (4, "eof-reached"),
            (5, "core-idle"),
            (6, "demuxer-cache-duration"),
            (7, "track-list"),
        ];
        for (id, prop) in observed {
            let _ = self.send_json(&json!({ "command": ["observe_property", id, prop] }));
        }

        // Background event reader thread -> emits `mpv://event` to Tauri WebView
        let app_handle = app.clone();
        std::thread::spawn(move || {
            let reader = BufReader::new(reader_file);
            for line in reader.lines().map_while(Result::ok) {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                    let _ = app_handle.emit("mpv://event", val);
                }
            }
        });

        Ok(())
    }

    pub fn send_json(&mut self, payload: &Value) -> Result<(), String> {
        let Some(writer) = self.ipc_writer.as_mut() else {
            return Err("mpv IPC not connected".to_string());
        };
        let mut line = serde_json::to_string(payload).map_err(|e| e.to_string())?;
        line.push('\n');
        writer
            .write_all(line.as_bytes())
            .and_then(|_| writer.flush())
            .map_err(|e| format!("mpv IPC write failed: {e}"))
    }

    pub fn shutdown(&mut self) {
        let _ = self.send_json(&json!({ "command": ["quit"] }));
        self.ipc_writer = None;
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.hide();
    }
}

impl Drop for MpvManager {
    fn drop(&mut self) {
        self.shutdown();
    }
}
