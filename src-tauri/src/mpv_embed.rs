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
use windows_sys::Win32::Foundation::{HWND, POINT};
#[cfg(windows)]
use windows_sys::Win32::Graphics::Gdi::{ClientToScreen, CreateSolidBrush};
#[cfg(windows)]
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
#[cfg(windows)]
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, IsIconic, RegisterClassW, SetWindowPos,
    ShowWindow, CS_HREDRAW, CS_VREDRAW, SWP_NOACTIVATE, SWP_SHOWWINDOW, SW_HIDE, SW_SHOWNA,
    WNDCLASSW, WS_CLIPCHILDREN, WS_CLIPSIBLINGS, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP,
};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const DEFAULT_MPV_PATH: &str = r"C:\Tools\MPV\mpv.exe";

pub struct MpvManager {
    parent_hwnd: isize,
    mpv_hwnd: isize,
    last_bounds: Option<(i32, i32, i32, i32)>,
    child: Option<Child>,
    cmd_writer: Option<File>,
    pipe_path: String,
    visible: bool,
}

impl Default for MpvManager {
    fn default() -> Self {
        Self {
            parent_hwnd: 0,
            mpv_hwnd: 0,
            last_bounds: None,
            child: None,
            cmd_writer: None,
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
unsafe fn register_mpv_window_class() {
    let hinstance = GetModuleHandleW(std::ptr::null());
    let name_w = wide("MieruMpvSurface");
    let wc = WNDCLASSW {
        style: CS_HREDRAW | CS_VREDRAW,
        lpfnWndProc: Some(DefWindowProcW),
        cbClsExtra: 0,
        cbWndExtra: 0,
        hInstance: hinstance,
        hIcon: std::ptr::null_mut(),
        hCursor: std::ptr::null_mut(),
        hbrBackground: CreateSolidBrush(0x0000_0000),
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
            register_mpv_window_class();
            let hinstance = GetModuleHandleW(std::ptr::null());
            let class_w = wide("MieruMpvSurface");

            // Borderless, no-taskbar top-level popup window positioned strictly behind the main
            // Tauri window in DWM's Z-order so DirectComposition transparent cutout reveals it.
            let mpv_hwnd = CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                class_w.as_ptr(),
                std::ptr::null(),
                WS_POPUP | WS_CLIPSIBLINGS | WS_CLIPCHILDREN,
                0,
                0,
                1,
                1,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                hinstance,
                std::ptr::null(),
            );
            self.mpv_hwnd = mpv_hwnd as isize;
        }
    }

    #[cfg(not(windows))]
    pub fn attach_parent(&mut self, _parent_hwnd: isize) {}

    #[cfg(windows)]
    fn apply_bounds_internal(&mut self, x: i32, y: i32, width: i32, height: i32) {
        if self.parent_hwnd == 0 || self.mpv_hwnd == 0 {
            return;
        }
        unsafe {
            let parent = self.parent_hwnd as HWND;
            let mpv_win = self.mpv_hwnd as HWND;

            if IsIconic(parent) != 0 {
                ShowWindow(mpv_win, SW_HIDE);
                return;
            }

            let mut origin = POINT { x: 0, y: 0 };
            if ClientToScreen(parent, &mut origin) == 0 {
                return;
            }

            let screen_x = origin.x + x;
            let screen_y = origin.y + y;
            let w = width.max(1);
            let h = height.max(1);

            // Passing `parent` as hWndInsertAfter locks mpv_win immediately BEHIND main Tauri window
            SetWindowPos(
                mpv_win,
                parent,
                screen_x,
                screen_y,
                w,
                h,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
            ShowWindow(mpv_win, SW_SHOWNA);
        }
    }

    pub fn set_bounds(&mut self, x: i32, y: i32, width: i32, height: i32) {
        self.last_bounds = Some((x, y, width, height));
        self.visible = true;
        #[cfg(windows)]
        self.apply_bounds_internal(x, y, width, height);
    }

    pub fn sync_position(&mut self) {
        if !self.visible {
            return;
        }
        if let Some((x, y, w, h)) = self.last_bounds {
            #[cfg(windows)]
            self.apply_bounds_internal(x, y, w, h);
        }
    }

    #[cfg(windows)]
    pub fn hide(&mut self) {
        self.visible = false;
        self.last_bounds = None;
        if self.mpv_hwnd != 0 {
            unsafe {
                ShowWindow(self.mpv_hwnd as HWND, SW_HIDE);
            }
        }
    }

    #[cfg(not(windows))]
    pub fn hide(&mut self) {
        self.visible = false;
        self.last_bounds = None;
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

    fn open_pipe_with_retry(&self, timeout_ms: u64) -> Result<File, String> {
        let deadline = Instant::now() + Duration::from_millis(timeout_ms);
        loop {
            match OpenOptions::new().read(true).write(true).open(&self.pipe_path) {
                Ok(f) => return Ok(f),
                Err(_) if Instant::now() < deadline => {
                    std::thread::sleep(Duration::from_millis(40));
                }
                Err(e) => {
                    return Err(format!("Timed out connecting to mpv IPC pipe: {e}"));
                }
            }
        }
    }

    pub fn ensure_started(
        &mut self,
        app: &AppHandle,
        custom_mpv_path: Option<&str>,
    ) -> Result<(), String> {
        if self.cmd_writer.is_some() {
            if let Some(child) = self.child.as_mut() {
                if child.try_wait().ok().flatten().is_none() {
                    return Ok(());
                }
            }
            self.cmd_writer = None;
        }

        if self.mpv_hwnd == 0 {
            return Err("MPV surface window not initialized".to_string());
        }

        let mpv_exe = Self::resolve_mpv_exe(custom_mpv_path);
        let mut cmd = Command::new(&mpv_exe);
        cmd.args([
            "--no-config",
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
            .map_err(|e| format!("Failed to launch mpv ({mpv_exe}): {e}"))?;
        self.child = Some(child);

        // Connection #1: Dedicated event reader pipe (avoids Windows sync Named Pipe R/W deadlock)
        let mut event_pipe = self.open_pipe_with_retry(4000)?;
        let observed = [
            (1, "time-pos"),
            (2, "duration"),
            (3, "pause"),
            (4, "eof-reached"),
            (5, "core-idle"),
            (6, "demuxer-cache-duration"),
        ];
        for (id, prop) in observed {
            let line = format!(
                "{}\n",
                json!({ "command": ["observe_property", id, prop] })
            );
            let _ = event_pipe.write_all(line.as_bytes());
        }
        let _ = event_pipe.flush();

        let app_handle = app.clone();
        std::thread::spawn(move || {
            let reader = BufReader::new(event_pipe);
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

        // Connection #2: Dedicated command writer pipe
        let cmd_pipe = self.open_pipe_with_retry(2000)?;
        self.cmd_writer = Some(cmd_pipe);

        Ok(())
    }

    pub fn send_json(&mut self, payload: &Value) -> Result<(), String> {
        let Some(writer) = self.cmd_writer.as_mut() else {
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
        self.cmd_writer = None;
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.hide();
        #[cfg(windows)]
        if self.mpv_hwnd != 0 {
            unsafe {
                DestroyWindow(self.mpv_hwnd as HWND);
            }
            self.mpv_hwnd = 0;
        }
    }
}

impl Drop for MpvManager {
    fn drop(&mut self) {
        self.shutdown();
    }
}
