//! Follow one concrete host HWND. This never moves or changes the host window.
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

static GENERATION: AtomicU64 = AtomicU64::new(0);
static USER_HIDDEN: AtomicBool = AtomicBool::new(false);
static HOST_HIDDEN: AtomicBool = AtomicBool::new(false);
static HOST_BOUND: AtomicBool = AtomicBool::new(false);
// Reject an old JS layout trying to restore a binding before recovery is synced.
static RECOVERY_PENDING: AtomicBool = AtomicBool::new(false);
static FOLLOW_MUTATION: std::sync::Mutex<()> = std::sync::Mutex::new(());
#[derive(Debug, PartialEq, Eq)]
enum ObserverAction {
    Ensure,
    Retain,
    Release,
}
fn observer_action(has_binding: bool, pause: bool) -> ObserverAction {
    if has_binding {
        ObserverAction::Ensure
    } else if pause {
        ObserverAction::Retain
    } else {
        ObserverAction::Release
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
pub struct FollowRect {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Side {
    Left,
    Right,
    Top,
    Bottom,
}
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HostIdentity {
    process_id: u32,
    process_started_at: String,
    thread_id: u32,
    class_name: String,
}
#[derive(Debug, Serialize)]
pub struct HostTarget {
    id: String,
    title: String,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}
#[derive(Debug, Serialize)]
pub struct HostStatus {
    state: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    target: Option<HostTarget>,
    #[serde(skip_serializing_if = "Option::is_none")]
    identity: Option<HostIdentity>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}
impl HostStatus {
    fn simple(state: &'static str) -> Self {
        Self {
            state,
            target: None,
            identity: None,
            error: None,
        }
    }
    fn unknown(error: impl ToString) -> Self {
        Self {
            error: Some(error.to_string()),
            ..Self::simple("unknown")
        }
    }
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FollowBinding {
    host_id: String,
    side: Side,
    host: FollowRect,
    canvas: FollowRect,
    visible: FollowRect,
    #[serde(default)]
    identity: Option<HostIdentity>,
    #[serde(default)]
    always_visible: bool,
}
impl FollowRect {
    fn valid(self) -> bool {
        self.x.abs_diff(0) <= 1_000_000
            && self.y.abs_diff(0) <= 1_000_000
            && (1..=32_768).contains(&self.width)
            && (1..=32_768).contains(&self.height)
    }
}
fn same_identity(expected: &HostIdentity, current: &HostIdentity) -> bool {
    expected == current
}
fn destroyed_hosts() -> &'static std::sync::Mutex<std::collections::HashMap<usize, HostIdentity>> {
    static HOSTS: std::sync::OnceLock<
        std::sync::Mutex<std::collections::HashMap<usize, HostIdentity>>,
    > = std::sync::OnceLock::new();
    HOSTS.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()))
}
fn record_host_destroyed(handle: usize, identity: &HostIdentity) {
    if let Ok(mut hosts) = destroyed_hosts().lock() {
        hosts.insert(handle, identity.clone());
    }
}
fn host_was_destroyed(handle: usize, identity: &HostIdentity) -> bool {
    destroyed_hosts()
        .lock()
        .map(|hosts| {
            hosts
                .get(&handle)
                .is_some_and(|old| same_identity(old, identity))
        })
        .unwrap_or(true)
}
fn clear_host_destroyed(handle: usize) {
    if let Ok(mut hosts) = destroyed_hosts().lock() {
        hosts.remove(&handle);
    }
}
#[derive(Debug, PartialEq, Eq)]
enum VisibilityAction {
    Hide,
    Show,
    Keep,
}
fn visibility_action(host_visible: bool, user_hidden: bool, host_hidden: bool) -> VisibilityAction {
    if user_hidden {
        VisibilityAction::Keep
    } else if !host_visible {
        VisibilityAction::Hide
    } else if host_visible && host_hidden {
        VisibilityAction::Show
    } else {
        VisibilityAction::Keep
    }
}
/// User intent and temporary host invisibility are independent. Only the user
/// visibility path emits the event which changes provider polling policy.
pub fn set_user_hidden(hidden: bool) {
    USER_HIDDEN.store(hidden, Ordering::SeqCst);
}
pub fn user_hidden() -> bool {
    USER_HIDDEN.load(Ordering::SeqCst)
}
fn presentation_allowed(user_visible: bool, host_hidden: bool) -> bool {
    user_visible && !host_hidden
}
/// A user may resume monitoring while the host is still minimized. Do not show
/// or focus the attached UI until its independent host visibility permits it.
pub fn user_presentation_allowed() -> bool {
    presentation_allowed(!user_hidden(), HOST_HIDDEN.load(Ordering::SeqCst))
}

/// Alt+Q is a native escape hatch from another application's visibility/z-order.
/// It must work even while the WebView is hidden or the host is minimized.
pub fn recover_host_binding(window: &tauri::WebviewWindow) -> Result<bool, String> {
    #[cfg(windows)]
    {
        let _mutation = FOLLOW_MUTATION.lock().map_err(|error| error.to_string())?;
        if !HOST_BOUND.swap(false, Ordering::SeqCst) {
            // A repeated press during JS acknowledgement must not hide the rescue.
            return Ok(RECOVERY_PENDING.load(Ordering::SeqCst));
        }
        GENERATION.fetch_add(1, Ordering::SeqCst);
        RECOVERY_PENDING.store(true, Ordering::SeqCst);
        release_host_observer()?;
        HOST_HIDDEN.store(false, Ordering::SeqCst);
        // Showing is owned by shortcuts after topmost is set.
        let _ = window;
        Ok(true)
    }
    #[cfg(not(windows))]
    { let _ = window; Ok(false) }
}

fn accept_follow_binding(has_binding: bool, recovery_pending: bool) -> bool {
    !has_binding || !recovery_pending
}

/// Preserve the contacted edge through host movement/resize. Only the actual
/// visible region is clamped; transparent WebView margins may cross the screen.
fn follow_position(
    base: FollowRect,
    original: FollowRect,
    host: FollowRect,
    side: Side,
    visible: FollowRect,
    area: FollowRect,
) -> (i32, i32) {
    let mut x = i64::from(base.x) + i64::from(host.x) - i64::from(original.x);
    let mut y = i64::from(base.y) + i64::from(host.y) - i64::from(original.y);
    if matches!(side, Side::Right) {
        x += i64::from(host.width) - i64::from(original.width);
    }
    if matches!(side, Side::Bottom) {
        y += i64::from(host.height) - i64::from(original.height);
    }
    let left = i64::from(area.x) - i64::from(visible.x);
    let top = i64::from(area.y) - i64::from(visible.y);
    let right = (left + i64::from(area.width) - i64::from(visible.width)).max(left);
    let bottom = (top + i64::from(area.height) - i64::from(visible.height)).max(top);
    (x.clamp(left, right) as i32, y.clamp(top, bottom) as i32)
}

#[cfg(windows)]
mod native {
    use super::*;
    use windows_sys::Win32::{
        Foundation::{FILETIME, HWND, RECT},
        Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS},
        UI::WindowsAndMessaging::*,
    };
    // Keep the existing Cargo feature set: these four kernel APIs only query
    // process identity; they do not request elevation or change another process.
    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> *mut std::ffi::c_void;
        fn GetProcessTimes(
            process: *mut std::ffi::c_void,
            created: *mut FILETIME,
            exit: *mut FILETIME,
            kernel: *mut FILETIME,
            user: *mut FILETIME,
        ) -> i32;
        fn CloseHandle(handle: *mut std::ffi::c_void) -> i32;
    }
    type WinEventProc =
        unsafe extern "system" fn(*mut std::ffi::c_void, u32, HWND, i32, i32, u32, u32);
    #[link(name = "user32")]
    extern "system" {
        fn SetWinEventHook(
            min: u32,
            max: u32,
            module: *mut std::ffi::c_void,
            callback: Option<WinEventProc>,
            pid: u32,
            thread: u32,
            flags: u32,
        ) -> *mut std::ffi::c_void;
        fn UnhookWinEvent(hook: *mut std::ffi::c_void) -> i32;
    }
    thread_local! {
        static WATCHED:std::cell::RefCell<Option<(usize,HostIdentity)>>=const {std::cell::RefCell::new(None)};
    }
    unsafe extern "system" fn on_destroy(
        _hook: *mut std::ffi::c_void,
        event: u32,
        hwnd: HWND,
        object: i32,
        child: i32,
        _thread: u32,
        _time: u32,
    ) {
        if event != 0x8001 || object != 0 || child != 0 {
            return;
        }
        WATCHED.with(|watched| {
            if let Some((handle, identity)) = watched.borrow().as_ref() {
                if *handle == hwnd as usize {
                    record_host_destroyed(*handle, identity);
                }
            }
        });
    }
    pub struct DestroyWatch(*mut std::ffi::c_void);
    impl Drop for DestroyWatch {
        fn drop(&mut self) {
            unsafe {
                UnhookWinEvent(self.0);
            }
            WATCHED.with(|watched| *watched.borrow_mut() = None);
        }
    }
    pub unsafe fn watch_destroy(
        host: HWND,
        identity: &HostIdentity,
    ) -> Result<DestroyWatch, String> {
        // Out-of-context WinEvent notifications are delivered on this dedicated
        // worker's message queue. No keyboard/mouse hook or host modification.
        let mut message = std::mem::zeroed();
        PeekMessageW(&mut message, std::ptr::null_mut(), 0, 0, PM_NOREMOVE);
        WATCHED.with(|watched| *watched.borrow_mut() = Some((host as usize, identity.clone())));
        let hook = SetWinEventHook(
            0x8001,
            0x8001,
            std::ptr::null_mut(),
            Some(on_destroy),
            identity.process_id,
            0,
            0,
        );
        if hook.is_null() {
            WATCHED.with(|watched| *watched.borrow_mut() = None);
            return Err(std::io::Error::last_os_error().to_string());
        }
        Ok(DestroyWatch(hook))
    }
    pub unsafe fn pump_events() {
        let mut message = std::mem::zeroed();
        while PeekMessageW(&mut message, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
            TranslateMessage(&message);
            DispatchMessageW(&message);
        }
    }
    pub unsafe fn identity(hwnd: HWND) -> Result<HostIdentity, String> {
        let mut pid = 0;
        let thread = GetWindowThreadProcessId(hwnd, &mut pid);
        if thread == 0 || pid == 0 {
            return Err("Cannot query host process".into());
        }
        let handle = OpenProcess(0x1000, 0, pid); // PROCESS_QUERY_LIMITED_INFORMATION
        if handle.is_null() {
            return Err(std::io::Error::last_os_error().to_string());
        }
        let (mut created, mut exited, mut kernel, mut user) = (
            std::mem::zeroed(),
            std::mem::zeroed(),
            std::mem::zeroed(),
            std::mem::zeroed(),
        );
        let ok = GetProcessTimes(handle, &mut created, &mut exited, &mut kernel, &mut user);
        CloseHandle(handle);
        if ok == 0 {
            return Err(std::io::Error::last_os_error().to_string());
        }
        let mut class = [0u16; 256];
        let length = GetClassNameW(hwnd, class.as_mut_ptr(), class.len() as i32);
        if length <= 0 {
            return Err("Cannot query host window class".into());
        }
        Ok(HostIdentity {
            process_id: pid,
            thread_id: thread,
            process_started_at: ((u64::from(created.dwHighDateTime) << 32)
                | u64::from(created.dwLowDateTime))
            .to_string(),
            class_name: String::from_utf16_lossy(&class[..length as usize]),
        })
    }
    pub unsafe fn frame(hwnd: HWND) -> Result<FollowRect, String> {
        let mut rect = std::mem::zeroed::<RECT>();
        if DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS as u32,
            &mut rect as *mut _ as _,
            std::mem::size_of_val(&rect) as u32,
        ) < 0
            && GetWindowRect(hwnd, &mut rect) == 0
        {
            return Err(std::io::Error::last_os_error().to_string());
        }
        let result = FollowRect {
            x: rect.left,
            y: rect.top,
            width: rect.right - rect.left,
            height: rect.bottom - rect.top,
        };
        if !result.valid() {
            return Err("Invalid host frame".into());
        }
        Ok(result)
    }
    pub unsafe fn host_visible(hwnd: HWND) -> bool {
        if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
            return false;
        }
        let mut cloaked = 0u32;
        !(DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED as u32,
            &mut cloaked as *mut _ as _,
            std::mem::size_of_val(&cloaked) as u32,
        ) >= 0
            && cloaked != 0)
    }
    pub unsafe fn query(own: HWND, host: HWND, expected: Option<&HostIdentity>) -> HostStatus {
        if expected.is_some_and(|value| host_was_destroyed(host as usize, value)) {
            return HostStatus::simple("destroyed");
        }
        if IsWindow(host) == 0 {
            return HostStatus::simple("destroyed");
        }
        if own == host || GetAncestor(host, GA_ROOT) != host {
            return HostStatus::unknown("Host must be another top-level window");
        }
        let current = match identity(host) {
            Ok(value) => value,
            Err(error) => return HostStatus::unknown(error),
        };
        let mut own_pid = 0;
        GetWindowThreadProcessId(own, &mut own_pid);
        if current.process_id == own_pid {
            return HostStatus::unknown("Cannot follow this application's own window");
        }
        if expected.is_some_and(|value| !same_identity(value, &current)) {
            return HostStatus::simple("destroyed");
        }
        let bounds = match frame(host) {
            Ok(value) => value,
            Err(error) => return HostStatus::unknown(error),
        };
        let mut title = [0u16; 512];
        let length = GetWindowTextW(host, title.as_mut_ptr(), title.len() as i32);
        if expected.is_none() {
            let committed = host_observer().lock().map_err(|error| error.to_string());
            let owns_lifetime = match committed {
                Ok(observer) => observer
                    .as_ref()
                    .is_some_and(|observer| observer.handle == host as usize),
                Err(error) => return HostStatus::unknown(error),
            };
            // A missing expected identity is not permission to erase a committed
            // lifetime's destroy marker. Explicit detach releases that lifetime.
            if owns_lifetime {
                if host_was_destroyed(host as usize, &current) {
                    return HostStatus::simple("destroyed");
                }
            } else {
                clear_host_destroyed(host as usize);
            }
        }
        let state = if IsIconic(host) != 0 {
            "minimized"
        } else if !host_visible(host) {
            "hidden"
        } else {
            "visible"
        };
        HostStatus {
            state,
            identity: Some(current),
            error: None,
            target: Some(HostTarget {
                id: (host as usize).to_string(),
                title: String::from_utf16_lossy(&title[..length.max(0) as usize]),
                x: bounds.x,
                y: bounds.y,
                width: bounds.width,
                height: bounds.height,
            }),
        }
    }
    pub unsafe fn restore(own: HWND, topmost: bool) {
        SetWindowPos(
            own,
            if topmost {
                HWND_TOPMOST
            } else {
                HWND_NOTOPMOST
            },
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        );
        if HOST_HIDDEN.swap(false, Ordering::SeqCst) && !user_hidden() {
            ShowWindow(own, SW_SHOWNOACTIVATE);
        }
    }
    /// Keep the card directly above its own host in z-order, below unrelated
    /// windows which are above that host. Never activate or modify the host.
    pub unsafe fn order(own: HWND, host: HWND, always_visible: bool) -> Result<(), String> {
        let own_top = GetWindowLongW(own, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST != 0;
        let host_top = GetWindowLongW(host, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST != 0;
        let want_top = always_visible || host_top;
        if own_top != want_top {
            if SetWindowPos(
                own,
                if want_top {
                    HWND_TOPMOST
                } else {
                    HWND_NOTOPMOST
                },
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            ) == 0
            {
                return Err(std::io::Error::last_os_error().to_string());
            }
        }
        if always_visible {
            return Ok(());
        }
        // If already directly before the host, avoid an unnecessary compositor op.
        if GetWindow(own, GW_HWNDNEXT) == host {
            return Ok(());
        }
        let mut previous = GetWindow(host, GW_HWNDPREV);
        if previous == own {
            previous = GetWindow(previous, GW_HWNDPREV);
        }
        let insert_after = if previous.is_null() {
            HWND_TOP
        } else if !host_top && (GetWindowLongW(previous, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST != 0) {
            HWND_TOP
        } else {
            previous
        };
        if SetWindowPos(
            own,
            insert_after,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        ) == 0
        {
            return Err(std::io::Error::last_os_error().to_string());
        }
        Ok(())
    }
}

/// The identity observer outlives movement workers. Pausing follow to drag or
/// re-layout must not lose destroy events for the still-committed host.
#[cfg(windows)]
struct HostObserver {
    handle: usize,
    identity: HostIdentity,
    cancel: std::sync::Arc<AtomicBool>,
    alive: std::sync::Arc<AtomicBool>,
}
#[cfg(windows)]
fn host_observer() -> &'static std::sync::Mutex<Option<HostObserver>> {
    static OBSERVER: std::sync::OnceLock<std::sync::Mutex<Option<HostObserver>>> =
        std::sync::OnceLock::new();
    OBSERVER.get_or_init(|| std::sync::Mutex::new(None))
}
#[cfg(windows)]
fn release_host_observer() -> Result<(), String> {
    let mut observer = host_observer().lock().map_err(|error| error.to_string())?;
    if let Some(previous) = observer.take() {
        previous.cancel.store(true, Ordering::SeqCst);
    }
    Ok(())
}
#[cfg(windows)]
fn ensure_host_observer(handle: usize, identity: &HostIdentity) -> Result<(), String> {
    let mut observer = host_observer().lock().map_err(|error| error.to_string())?;
    if observer.as_ref().is_some_and(|existing| {
        existing.handle == handle
            && same_identity(&existing.identity, identity)
            && existing.alive.load(Ordering::SeqCst)
    }) {
        return Ok(());
    }
    let cancel = std::sync::Arc::new(AtomicBool::new(false));
    let alive = std::sync::Arc::new(AtomicBool::new(true));
    let worker_cancel = cancel.clone();
    let worker_alive = alive.clone();
    let expected = identity.clone();
    let (ready_tx, ready_rx) = std::sync::mpsc::sync_channel(1);
    std::thread::Builder::new()
        .name("ashare-host-lifetime".into())
        .spawn(move || unsafe {
            let host = handle as windows_sys::Win32::Foundation::HWND;
            let _watch = match native::watch_destroy(host, &expected) {
                Ok(watch) => {
                    let _ = ready_tx.send(Ok(()));
                    watch
                }
                Err(error) => {
                    worker_alive.store(false, Ordering::SeqCst);
                    let _ = ready_tx.send(Err(error));
                    return;
                }
            };
            while !worker_cancel.load(Ordering::SeqCst) {
                native::pump_events();
                if host_was_destroyed(handle, &expected) {
                    break;
                }
                if windows_sys::Win32::UI::WindowsAndMessaging::IsWindow(host) == 0 {
                    record_host_destroyed(handle, &expected);
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(8));
            }
            worker_alive.store(false, Ordering::SeqCst);
        })
        .map_err(|error| error.to_string())?;
    if let Err(error) = ready_rx
        .recv_timeout(std::time::Duration::from_millis(1000))
        .map_err(|error| format!("Host destroy watch did not start: {error}"))
        .and_then(|result| result)
    {
        cancel.store(true, Ordering::SeqCst);
        return Err(error);
    }
    // The replacement is armed before releasing the old observer. Hook threads
    // never acquire this metadata lock, and no HWND mutation runs under it.
    if let Some(previous) = observer.replace(HostObserver {
        handle,
        identity: identity.clone(),
        cancel,
        alive,
    }) {
        previous.cancel.store(true, Ordering::SeqCst);
    }
    Ok(())
}

/// Enumerating visible snap candidates cannot tell hidden from destroyed.
/// Query the committed identity independently; unknown preserves the binding.
#[tauri::command]
pub fn query_dock_host(
    window: tauri::WebviewWindow,
    host_id: String,
    identity: Option<HostIdentity>,
) -> Result<HostStatus, String> {
    #[cfg(windows)]
    unsafe {
        let host = host_id.parse::<usize>().map_err(|_| "Invalid host id")?;
        let own = window.hwnd().map_err(|error| error.to_string())?.0 as _;
        return Ok(native::query(own, host as _, identity.as_ref()));
    }
    #[cfg(not(windows))]
    {
        let _ = (window, host_id, identity);
        Ok(HostStatus::unknown(
            "Window binding is only available on Windows",
        ))
    }
}

/// Returns after validating the command; the worker retains the same binding
/// through host minimize/hide/restore and moves only this application's window.
#[tauri::command]
pub fn configure_dock_follow(
    window: tauri::WebviewWindow,
    binding: Option<FollowBinding>,
    restore_topmost: Option<bool>,
    pause: Option<bool>,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        use tauri::Emitter;
        use windows_sys::Win32::{
            Foundation::HWND,
            Graphics::Gdi::{
                GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
            },
            UI::WindowsAndMessaging::*,
        };
        let own_handle = window.hwnd().map_err(|error| error.to_string())?.0 as usize;
        let _mutation = FOLLOW_MUTATION.lock().map_err(|error| error.to_string())?;
        if !accept_follow_binding(binding.is_some(), RECOVERY_PENDING.load(Ordering::SeqCst)) {
            return Err("Attachment cancelled by Alt+Q recovery".into());
        }
        let Some(mut binding) = binding else {
            GENERATION.fetch_add(1, Ordering::SeqCst);
            if observer_action(false, pause.unwrap_or(false)) == ObserverAction::Release {
                release_host_observer()?;
                HOST_BOUND.store(false, Ordering::SeqCst);
                RECOVERY_PENDING.store(false, Ordering::SeqCst);
                unsafe {
                    native::restore(own_handle as HWND, restore_topmost.unwrap_or(false));
                }
            }
            return Ok(());
        };
        if !binding.host.valid()
            || !binding.canvas.valid()
            || !binding.visible.valid()
            || binding.visible.x < 0
            || binding.visible.y < 0
            || i64::from(binding.visible.x) + i64::from(binding.visible.width)
                > i64::from(binding.canvas.width)
            || i64::from(binding.visible.y) + i64::from(binding.visible.height)
                > i64::from(binding.canvas.height)
        {
            return Err("Invalid follow bounds".into());
        }
        let host_handle = binding
            .host_id
            .parse::<usize>()
            .map_err(|_| "Invalid follow host")?;
        let status =
            unsafe { native::query(own_handle as _, host_handle as _, binding.identity.as_ref()) };
        if status.state == "destroyed" {
            return Err("The bound host has closed or its identity changed".into());
        }
        if status.state == "unknown" {
            return Err(status
                .error
                .unwrap_or_else(|| "Cannot verify bound host".into()));
        }
        binding.identity = status.identity;
        if observer_action(true, pause.unwrap_or(false)) == ObserverAction::Ensure {
            ensure_host_observer(
                host_handle,
                binding
                    .identity
                    .as_ref()
                    .expect("identity validated by host query"),
            )?;
        }
        // Setting layer policy is part of the actual native command, not a DOM illusion.
        unsafe {
            native::order(own_handle as _, host_handle as _, binding.always_visible)?;
        }
        HOST_BOUND.store(true, Ordering::SeqCst);
        let token = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
        std::thread::Builder::new()
            .name("ashare-dock-follow".into())
            .spawn(move || unsafe {
                let own = own_handle as HWND;
                let host = host_handle as HWND;
                let watched_identity = binding
                    .identity
                    .as_ref()
                    .expect("identity validated before spawning");
                let mut next_identity = std::time::Instant::now();
                while GENERATION.load(Ordering::SeqCst) == token && IsWindow(own) != 0 {
                    if host_was_destroyed(host_handle, watched_identity) {
                        break;
                    }
                    if IsWindow(host) == 0 {
                        record_host_destroyed(host_handle, watched_identity);
                        break;
                    }
                    // A PID/creation stamp also prevents reusing a HWND from a new process.
                    if std::time::Instant::now() >= next_identity {
                        let status = native::query(own, host, binding.identity.as_ref());
                        if status.state == "destroyed" {
                            break;
                        }
                        if status.state == "unknown" {
                            std::thread::sleep(std::time::Duration::from_millis(40));
                            continue;
                        }
                        next_identity =
                            std::time::Instant::now() + std::time::Duration::from_millis(250);
                    }
                    let host_visible = native::host_visible(host);
                    // HWND writes run on the owning UI thread. Holding a worker
                    // lock across synchronous ShowWindow/SetWindowPos can deadlock
                    // against Alt+Q on that same UI thread.
                    if window.run_on_main_thread(move || {
                    let Ok(_mutation) = FOLLOW_MUTATION.lock() else { return; };
                    if GENERATION.load(Ordering::SeqCst) != token { return; }
                    let own = own_handle as HWND;
                    match visibility_action(
                        host_visible,
                        user_hidden(),
                        HOST_HIDDEN.load(Ordering::SeqCst),
                    ) {
                        VisibilityAction::Hide => {
                            if IsWindowVisible(own) != 0 {
                                ShowWindow(own, SW_HIDE);
                            }
                            HOST_HIDDEN.store(true, Ordering::SeqCst);
                        }
                        VisibilityAction::Show => {
                            ShowWindow(own, SW_SHOWNOACTIVATE);
                            HOST_HIDDEN.store(false, Ordering::SeqCst);
                            if user_hidden() {
                                ShowWindow(own, SW_HIDE);
                            }
                        }
                        VisibilityAction::Keep => {}
                    }
                    }).is_err() { break; }
                    if !host_visible || user_hidden() {
                        std::thread::sleep(std::time::Duration::from_millis(40));
                        continue;
                    }
                    let current_host = match native::frame(host) {
                        Ok(frame) => frame,
                        Err(_) => {
                            std::thread::sleep(std::time::Duration::from_millis(40));
                            continue;
                        }
                    };
                    let monitor = MonitorFromWindow(host, MONITOR_DEFAULTTONEAREST);
                    let mut info = std::mem::zeroed::<MONITORINFO>();
                    info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
                    if monitor.is_null() || GetMonitorInfoW(monitor, &mut info) == 0 {
                        std::thread::sleep(std::time::Duration::from_millis(40));
                        continue;
                    }
                    let area = FollowRect {
                        x: info.rcWork.left,
                        y: info.rcWork.top,
                        width: info.rcWork.right - info.rcWork.left,
                        height: info.rcWork.bottom - info.rcWork.top,
                    };
                    let position = follow_position(
                        binding.canvas,
                        binding.host,
                        current_host,
                        binding.side,
                        binding.visible,
                        area,
                    );
                    let reporting_window = window.clone();
                    let always_visible = binding.always_visible;
                    if window.run_on_main_thread(move || {
                    let Ok(_mutation) = FOLLOW_MUTATION.lock() else { return; };
                    if GENERATION.load(Ordering::SeqCst) != token { return; }
                    let own = own_handle as HWND;
                    let host = host_handle as HWND;
                    let mut own_rect = std::mem::zeroed();
                    if GetWindowRect(own, &mut own_rect) == 0 { return; }
                    if (own_rect.left, own_rect.top) != position
                        && SetWindowPos(
                            own,
                            std::ptr::null_mut(),
                            position.0,
                            position.1,
                            0,
                            0,
                            SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
                        ) == 0
                    {
                        let _ = reporting_window.emit(
                            "app://dock-follow-error",
                            std::io::Error::last_os_error().to_string(),
                        );
                        return;
                    }
                    if let Err(error) = native::order(own, host, always_visible) {
                        let _ = reporting_window.emit("app://dock-follow-error", error);
                    }
                    }).is_err() { break; }
                    std::thread::sleep(std::time::Duration::from_millis(8));
                }
            })
            .map_err(|error| error.to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (window, binding, restore_topmost, pause);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recovery_fences_old_binding_until_the_frontend_releases_it() {
        assert!(!accept_follow_binding(true, true));
        assert!(accept_follow_binding(false, true));
        assert!(accept_follow_binding(true, false));
        assert!(accept_follow_binding(false, false));
    }
    fn rect(x: i32, y: i32, width: i32, height: i32) -> FollowRect {
        FollowRect {
            x,
            y,
            width,
            height,
        }
    }
    #[test]
    fn every_side_follows_continuous_host_translation() {
        let host = rect(500, 200, 800, 600);
        let canvas = rect(1320, 300, 360, 300);
        let area = rect(0, 0, 2560, 1440);
        for side in [Side::Left, Side::Right, Side::Top, Side::Bottom] {
            for step in 1..=20 {
                assert_eq!(
                    follow_position(
                        canvas,
                        host,
                        rect(500 + step * 3, 200 + step * 2, 800, 600),
                        side,
                        rect(0, 0, 360, 300),
                        area
                    ),
                    (1320 + step * 3, 300 + step * 2)
                );
            }
        }
    }
    #[test]
    fn right_and_bottom_bindings_follow_the_resized_host_edge() {
        let host = rect(500, 200, 800, 600);
        let canvas = rect(1320, 300, 360, 300);
        let resized = rect(530, 210, 900, 700);
        let area = rect(0, 0, 2560, 1440);
        assert_eq!(
            follow_position(
                canvas,
                host,
                resized,
                Side::Right,
                rect(0, 0, 360, 300),
                area
            ),
            (1450, 310)
        );
        assert_eq!(
            follow_position(
                canvas,
                host,
                resized,
                Side::Bottom,
                rect(0, 0, 360, 300),
                area
            ),
            (1350, 410)
        );
        assert_eq!(
            follow_position(
                canvas,
                host,
                resized,
                Side::Left,
                rect(0, 0, 360, 300),
                area
            ),
            (1350, 310)
        );
        assert_eq!(
            follow_position(canvas, host, resized, Side::Top, rect(0, 0, 360, 300), area),
            (1350, 310)
        );
    }
    #[test]
    fn clamps_the_whole_canvas_on_negative_coordinate_monitors() {
        let host = rect(-1000, 0, 800, 600);
        let canvas = rect(-190, 20, 540, 450);
        let area = rect(-2560, -200, 2560, 1440);
        assert_eq!(
            follow_position(
                canvas,
                host,
                rect(-700, -400, 800, 600),
                Side::Right,
                rect(0, 0, 540, 450),
                area
            ),
            (-540, -200)
        );
        assert_eq!(
            follow_position(
                canvas,
                host,
                rect(-4000, 1400, 800, 600),
                Side::Right,
                rect(0, 0, 540, 450),
                area
            ),
            (-2560, 790)
        );
    }
    #[test]
    fn a_small_visible_circle_reaches_the_screen_edge_before_clamping() {
        let host = rect(500, 200, 800, 600);
        let canvas = rect(1308, 200, 360, 300);
        let circle = rect(0, 124, 52, 52);
        let area = rect(0, 0, 1920, 1040);
        let (x, y) = follow_position(
            canvas,
            host,
            rect(1300, 1000, 800, 600),
            Side::Right,
            circle,
            area,
        );
        assert_eq!((x, y), (1868, 864));
        assert_eq!(x + circle.x + circle.width, 1920);
        assert_eq!(y + circle.y + circle.height, 1040);
        assert!(
            x + canvas.width > 1920,
            "Only the invisible canvas is allowed beyond the screen"
        );
    }
    #[test]
    fn accepts_the_frontend_binding_and_rejects_invalid_direction() {
        let value = serde_json::json!({"hostId":"12345","side":"right","host":{"x":500,"y":200,"width":800,"height":600},"canvas":{"x":1308,"y":200,"width":360,"height":300},"visible":{"x":0,"y":124,"width":52,"height":52}});
        let binding: FollowBinding = serde_json::from_value(value.clone()).unwrap();
        assert_eq!(binding.host_id, "12345");
        assert!(binding.host.valid());
        let mut invalid = value;
        invalid["side"] = "diagonal".into();
        assert!(serde_json::from_value::<FollowBinding>(invalid).is_err());
        assert!(!rect(0, 0, 0, 1).valid());
        assert!(!rect(i32::MIN, 0, 360, 300).valid());
    }
    #[test]
    fn host_minimize_hides_but_retains_binding_and_restore_does_not_override_user_hide() {
        assert_eq!(
            visibility_action(false, false, false),
            VisibilityAction::Hide
        );
        assert_eq!(visibility_action(true, false, true), VisibilityAction::Show);
        assert_eq!(visibility_action(true, true, true), VisibilityAction::Keep);
        assert_eq!(
            visibility_action(false, true, false),
            VisibilityAction::Keep
        );
    }
    #[test]
    fn identity_mismatch_rejects_a_reused_window_even_with_the_same_title() {
        let original = HostIdentity {
            process_id: 4,
            process_started_at: "100".into(),
            thread_id: 8,
            class_name: "Test".into(),
        };
        let mut current = original.clone();
        assert!(same_identity(&original, &current));
        current.process_started_at = "101".into();
        assert!(!same_identity(&original, &current));
        current = original.clone();
        current.process_id = 5;
        assert!(!same_identity(&original, &current));
        current = original.clone();
        current.thread_id = 9;
        assert!(!same_identity(&original, &current));
    }

    #[test]
    fn an_observed_destroy_prevents_same_process_hwnd_reuse_until_explicit_rebind() {
        let original = HostIdentity {
            process_id: 41,
            process_started_at: "110".into(),
            thread_id: 81,
            class_name: "Test".into(),
        };
        record_host_destroyed(9812, &original);
        assert!(host_was_destroyed(9812, &original));
        // A new explicit bind, rather than polling, acknowledges this new HWND.
        clear_host_destroyed(9812);
        assert!(!host_was_destroyed(9812, &original));
    }

    #[test]
    fn user_restore_while_host_is_minimized_resumes_intent_without_showing_or_focusing_ui() {
        assert!(!presentation_allowed(true, true));
        assert!(!presentation_allowed(false, false));
        assert!(presentation_allowed(true, false));
        // A delayed show racing host minimization must be corrected too.
        assert_eq!(
            visibility_action(false, false, true),
            VisibilityAction::Hide
        );
    }

    #[test]
    fn pausing_movement_retains_the_committed_host_observer_but_detach_releases_it() {
        assert_eq!(observer_action(false, true), ObserverAction::Retain);
        assert_eq!(observer_action(false, false), ObserverAction::Release);
        assert_eq!(observer_action(true, false), ObserverAction::Ensure);
        assert_eq!(observer_action(true, true), ObserverAction::Ensure);
    }
}
