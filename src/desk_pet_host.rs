//! WebView2 透明窗口。7paws 的 three.js 场景只负责画猫，位置和穿透由这里管。

use std::cell::Cell;
use std::ffi::c_void;
use std::sync::Mutex;

use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{CoreWebView2EnvironmentOptions, CreateCoreWebView2CompositionControllerCompletedHandler, CreateCoreWebView2ControllerCompletedHandler, CreateCoreWebView2EnvironmentCompletedHandler, NavigationCompletedEventHandler, WebMessageReceivedEventHandler};
use windows::core::{w, Interface, PCWSTR, PWSTR};
use windows::Win32::System::WinRT::EventRegistrationToken;
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Dwm::DwmExtendFrameIntoClientArea;
use windows::Win32::UI::Controls::MARGINS;
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, HBRUSH, MONITORINFO, MONITOR_DEFAULTTONEAREST};
use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, COINIT_APARTMENTTHREADED};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, MapVirtualKeyW, MAPVK_VK_TO_VSC_EX, VK_LBUTTON, VK_MBUTTON, VK_MENU, VK_RBUTTON};
use windows::Win32::UI::WindowsAndMessaging::*;

use super::{clamp_window, place, Anchor, Content, Prefs, Px};

struct Host {
    hwnd: HWND,
    controller: Option<ICoreWebView2Controller>,
    webview: Option<ICoreWebView2>,
    ready: bool,
    shown: bool,
    free: bool,
    click_through: bool,
    privacy: bool,
    veil: bool,
    edge_peek: bool,
    peek_until: u64,
    password_at: u64,
    dragging: bool,
    was_down: bool,
    drag: (i32, i32),
    cursor: (i32, i32),
    buttons: u8,
    ignore: bool,
    rect: (i32, i32, i32, i32),
    options: String,
    island: isize,
    moved: Option<(i32, i32)>,
    want_show: bool,
    composition: Option<CompositionKeep>,
}

struct CompositionKeep {
    _queue: Option<windows::System::DispatcherQueueController>,
    _compositor: windows::UI::Composition::Compositor,
    _target: windows::UI::Composition::Desktop::DesktopWindowTarget,
}

struct Keys {
    held: Vec<u32>,
    queue: Vec<Queued>,
    seeded: bool,
}
struct Queued {
    scan: u32,
    extended: bool,
    down: bool,
    repeat: bool,
}

static KEYS: Mutex<Keys> = Mutex::new(Keys { held: Vec::new(), queue: Vec::new(), seeded: false });
static REGIONS: Mutex<Vec<[f64; 4]>> = Mutex::new(Vec::new());
static FRAME: Mutex<Content> = Mutex::new(Content::full());
static COMPOSITION: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
const WS_EX_NOREDIRECTIONBITMAP: WINDOW_EX_STYLE = WINDOW_EX_STYLE(0x0020_0000);
static ERROR: Mutex<String> = Mutex::new(String::new());

thread_local! {
    static HOST: Cell<*mut Host> = const { Cell::new(std::ptr::null_mut()) };
    static BUSY: Cell<bool> = const { Cell::new(false) };
    static FAILED: Cell<bool> = const { Cell::new(false) };
}

pub(super) fn error() -> Option<String> {
    let text = ERROR.lock().ok()?.clone();
    (!text.is_empty()).then_some(text)
}

pub(super) fn sync(prefs: &mut Prefs, anchor: Option<&Anchor>) -> bool {
    if !prefs.enabled {
        FAILED.with(|failed| failed.set(false));
        set_error("");
        destroy();
        return false;
    }
    let Some(anchor) = anchor.filter(|anchor| anchor.show) else {
        with_host(|host| host.hide());
        return false;
    };
    if host_ptr().is_null() {
        if FAILED.with(|failed| failed.get()) { return false; }
        if let Err(message) = create(anchor) {
            set_error(&message);
            FAILED.with(|failed| failed.set(true));
            return false;
        }
    }
    let mut changed = false;
    let content = FRAME.lock().map(|frame| *frame).unwrap_or(Content::full());
    with_host(|host| {
        let (mut x, mut y, w, h, pinned) = place(prefs, anchor, content);
        changed = pinned;
        host.free = prefs.free;
        host.click_through = prefs.click_through;
        host.privacy = prefs.privacy;
        host.edge_peek = prefs.edge_peek;
        host.island = anchor.island;
        if host.free && host.edge_peek && !host.dragging {
            let monitor = monitor_at(host.cursor);
            let settled = super::clamp_window(x, y, (w, h), content, monitor);
            let now = now_ms();
            let near = near_rect(host.cursor, x, y, w, h, 56) || near_rect(host.cursor, host.rect.0, host.rect.1, w, h, 56);
            if (x, y) != settled && near { host.peek_until = now.saturating_add(1800); }
            if now < host.peek_until { x = settled.0; y = settled.1; }
        }
        host.place_window(x, y, w, h, true);
        // 这扇窗口的 WM_TIMER 到不了自己的过程（样式从创建后就不再更新）。
        // 按键队列和拖动都放在岛的刷新里处理。
        host.tick();
        host.publish(prefs);
        if let Some(pos) = host.moved.take() {
            prefs.x = Some(pos.0);
            prefs.y = Some(pos.1);
            changed = true;
        }
    });
    changed
}

fn options_json(prefs: &Prefs, veil: bool) -> String {
    serde_json::json!({
        "t": "opt",
        "coat": super::normalize_coat(&prefs.coat),
        "opacity": super::snap_opacity(prefs.opacity) as f32 / 100.0,
        "layout": if prefs.layout_104 { "108" } else { "65" },
        "character": super::normalize_character(&prefs.character),
        "engine": if prefs.engine == "2d" { "2d" } else { "3d" },
        "fur": prefs.fur,
        "sleep": prefs.sleep,
        "sleepMinutes": prefs.sleep_mins.clamp(1, 120),
        "labels": prefs.labels && !veil,
        "privacy": prefs.privacy || veil,
        "veil": veil,
        "leftMouse": prefs.left_mouse,
        "purrPet": prefs.purr,
        "purrSleep": prefs.purr_sleep,
        "annoy": prefs.annoy,
        "viewer": prefs.viewer,
        "keySound": prefs.key_sound,
        "mouseSound": prefs.mouse_sound,
        "species": super::normalize_species(&prefs.species),
        "mood": super::mood_now(),
    }).to_string()
}

fn create(anchor: &Anchor) -> std::result::Result<(), String> {
    unsafe { let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED); }
    let class = w!("YunyuDeskPet");
    let instance = unsafe { GetModuleHandleW(None) }.map_err(|error| error.to_string())?;
    let wc = WNDCLASSW {
        lpfnWndProc: Some(wndproc),
        hInstance: instance.into(),
        lpszClassName: class,
        hbrBackground: HBRUSH::default(),
        ..Default::default()
    };
    unsafe {
        if RegisterClassW(&wc) == 0 {
            let code = GetLastError();
            if code != ERROR_CLASS_ALREADY_EXISTS { return Err(format!("桌宠窗口类注册失败（{code:?}）")); }
        }
        let hwnd = CreateWindowExW(
            WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
            class, w!("云屿桌宠"), WS_POPUP,
            0, 0, 64, 64, None, None, instance, None,
        ).map_err(|error| error.to_string())?;
        let margins = MARGINS { cxLeftWidth: -1, cxRightWidth: -1, cyTopHeight: -1, cyBottomHeight: -1 };
        let _ = DwmExtendFrameIntoClientArea(hwnd, &margins);
        let host = Box::new(Host {
            hwnd, controller: None, webview: None, ready: false, shown: false,
            free: false, click_through: false, privacy: false, veil: false, edge_peek: true, peek_until: 0, password_at: 0,
            ignore: false,
            dragging: false, was_down: false,
            drag: (0, 0), cursor: (0, 0), buttons: 0, rect: (0, 0, 64, 64),
            options: String::new(), island: anchor.island, moved: None, want_show: false, composition: None,
        });
        let ptr = Box::into_raw(host);
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, ptr as isize);
        HOST.with(|slot| slot.set(ptr));
        let _ = SetTimer(hwnd, 1, 33, None);
        let folder = match assets_dir() {
            Ok(path) => path,
            Err(error) => { destroy_hwnd(hwnd); return Err(error.to_string()); }
        };
        let data = crate::model::config_dir().join("webview2-deskpet");
        if let Err(error) = std::fs::create_dir_all(&data) {
            destroy_hwnd(hwnd);
            return Err(error.to_string());
        }
        let folder_w = wide(&folder.to_string_lossy());
        let data_w = wide(&data.to_string_lossy());
        if let Err(error) = start_environment(hwnd, folder_w, data_w) {
            destroy_hwnd(hwnd);
            return Err(error.to_string());
        }
    }
    Ok(())
}

fn note(text: &str) {
    use std::io::Write;
    let path = std::env::temp_dir().join("yunyu-deskpet.log");
    if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{text}");
    }
}

fn start_environment(hwnd: HWND, folder: Vec<u16>, data: Vec<u16>) -> windows::core::Result<()> {
    let _ = std::fs::write(std::env::temp_dir().join("yunyu-deskpet.log"), "");
    let options = CoreWebView2EnvironmentOptions::default();
    unsafe { options.set_additional_browser_arguments("--autoplay-policy=no-user-gesture-required".into()); }
    let options: ICoreWebView2EnvironmentOptions = options.into();
    unsafe {
        CreateCoreWebView2EnvironmentWithOptions(
            PCWSTR::null(),
            PCWSTR(data.as_ptr()),
            &options,
            &CreateCoreWebView2EnvironmentCompletedHandler::create(Box::new(move |hr, environment| {
                if hr.is_err() {
                    note(&format!("environment {hr:?}"));
                    fail(hwnd, "没有找到 WebView2 运行时，桌宠无法显示。");
                    return Ok(());
                }
                let Some(environment) = environment else { return Ok(()) };
                environment.CreateCoreWebView2Controller(hwnd, &CreateCoreWebView2ControllerCompletedHandler::create(Box::new(move |hr, controller| {
                    if hr.is_err() {
                        note(&format!("hwnd controller {hr:?}"));
                        fail(hwnd, "桌宠画面没有创建出来。");
                        return Ok(());
                    }
                    if let Some(controller) = controller {
                        if let Err(error) = attach(hwnd, controller, &folder) { note(&format!("attach {error:?}")); }
                    }
                    Ok(())
                })))?;
                Ok(())
            })),
        )
    }
}

fn fallback_controller(hwnd: HWND, environment: &ICoreWebView2Environment, folder: Vec<u16>) -> windows::core::Result<()> {
    note("fallback hwnd controller");
    COMPOSITION.store(false, std::sync::atomic::Ordering::Relaxed);
    unsafe {
        environment.CreateCoreWebView2Controller(hwnd, &CreateCoreWebView2ControllerCompletedHandler::create(Box::new(move |hr, controller| {
            if hr.is_err() {
                note(&format!("hwnd controller {hr:?}"));
                fail(hwnd, "桌宠画面没有创建出来。");
                return Ok(());
            }
            if let Some(controller) = controller {
                if let Err(error) = attach(hwnd, controller, &folder) { note(&format!("attach {error:?}")); }
            }
            Ok(())
        })))
    }
}

fn attach_visual(hwnd: HWND, composition: &ICoreWebView2CompositionController, controller: ICoreWebView2Controller, folder: &[u16]) -> windows::core::Result<()> {
    use windows::Foundation::Numerics::Vector2;
    use windows::UI::Composition::Compositor;
    use windows::Win32::System::WinRT::Composition::ICompositorDesktopInterop;
    use windows::Win32::System::WinRT::{CreateDispatcherQueueController, DispatcherQueueOptions, RoInitialize, DQTAT_COM_NONE, DQTYPE_THREAD_CURRENT, RO_INIT_SINGLETHREADED};
    unsafe { let _ = RoInitialize(RO_INIT_SINGLETHREADED); }
    let queue = unsafe {
        CreateDispatcherQueueController(DispatcherQueueOptions {
            dwSize: std::mem::size_of::<DispatcherQueueOptions>() as u32,
            threadType: DQTYPE_THREAD_CURRENT,
            apartmentType: DQTAT_COM_NONE,
        }).ok()
    };
    let compositor = Compositor::new()?;
    let interop = compositor.cast::<ICompositorDesktopInterop>()?;
    let target = unsafe { interop.CreateDesktopWindowTarget(hwnd, true)? };
    let root = compositor.CreateContainerVisual()?;
    root.SetRelativeSizeAdjustment(Vector2 { X: 1.0, Y: 1.0 })?;
    target.SetRoot(&root)?;
    let web = compositor.CreateContainerVisual()?;
    web.SetRelativeSizeAdjustment(Vector2 { X: 1.0, Y: 1.0 })?;
    root.Children()?.InsertAtTop(&web)?;
    unsafe { composition.SetRootVisualTarget(&web.cast::<windows::core::IUnknown>()?)? };
    attach(hwnd, controller, folder)?;
    with_host(|host| {
        if host.hwnd == hwnd {
            host.composition = Some(CompositionKeep { _queue: queue, _compositor: compositor, _target: target });
        }
    });
    COMPOSITION.store(true, std::sync::atomic::Ordering::Relaxed);
    Ok(())
}

fn attach(hwnd: HWND, controller: ICoreWebView2Controller, folder: &[u16]) -> windows::core::Result<()> {
    unsafe {
        if let Ok(controller2) = controller.cast::<ICoreWebView2Controller2>() {
            let _ = controller2.SetDefaultBackgroundColor(COREWEBVIEW2_COLOR { A: 0, R: 0, G: 0, B: 0 });
        }
        let webview = controller.CoreWebView2()?;
        if let Ok(settings) = webview.Settings() {
            let _ = settings.SetAreDefaultContextMenusEnabled(false);
            let _ = settings.SetIsStatusBarEnabled(false);
            let _ = settings.SetAreDevToolsEnabled(false);
            let _ = settings.SetIsZoomControlEnabled(false);
        }
        if let Ok(webview3) = webview.cast::<ICoreWebView2_3>() {
            let _ = webview3.SetVirtualHostNameToFolderMapping(
                w!("deskpet.yunyu"),
                PCWSTR(folder.as_ptr()),
                COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_ALLOW,
            );
        }
        let mut token = EventRegistrationToken::default();
        let _ = webview.add_WebMessageReceived(&WebMessageReceivedEventHandler::create(Box::new(|_, args| {
            let Some(args) = args else { return Ok(()) };
            if let Some(text) = message_text(&args) { store_message(&text); }
            Ok(())
        })), &mut token);
        let _ = webview.add_NavigationCompleted(&NavigationCompletedEventHandler::create(Box::new(move |_, _| {
            note("navigation completed");
            with_host(|host| {
                if host.hwnd == hwnd {
                    host.ready = true;
                    if host.want_show { host.show(); }
                }
            });
            Ok(())
        })), &mut token);
        webview.Navigate(w!("https://deskpet.yunyu/index.html"))?;
        controller.SetIsVisible(true)?;
        if let Some((_, _, width, height)) = with_host(|host| host.rect) {
            let _ = controller.SetBounds(RECT { left: 0, top: 0, right: width, bottom: height });
        }
        with_host(|host| {
            if host.hwnd == hwnd {
                host.controller = Some(controller);
                host.webview = Some(webview);
            }
        });
    }
    Ok(())
}

fn message_text(args: &ICoreWebView2WebMessageReceivedEventArgs) -> Option<String> {
    unsafe {
        let mut raw = PWSTR::null();
        // 页面发的是对象。TryGetWebMessageAsString 只接受字符串，对象会直接失败，命中区就一直是空的。
        args.WebMessageAsJson(&mut raw).ok()?;
        if raw.is_null() { return None; }
        let mut len = 0;
        while *raw.0.add(len) != 0 { len += 1; }
        let text = String::from_utf16_lossy(std::slice::from_raw_parts(raw.0, len));
        CoTaskMemFree(Some(raw.0 as *const c_void));
        Some(text)
    }
}

fn store_message(text: &str) {
    if let Some(regions) = super::parse_regions(text) {
        if let Ok(mut slot) = REGIONS.lock() { *slot = regions; }
    }
    if let Some(frame) = super::parse_frame(text) {
        if let Ok(mut slot) = FRAME.lock() { *slot = frame; }
    }
}

fn fail(hwnd: HWND, message: &str) {
    set_error(message);
    FAILED.with(|failed| failed.set(true));
    destroy_hwnd(hwnd);
}

fn destroy() {
    let ptr = host_ptr();
    if ptr.is_null() { return; }
    unsafe { if let Some(host) = ptr.as_ref() { destroy_hwnd(host.hwnd); } }
}

fn destroy_hwnd(hwnd: HWND) {
    if let Ok(mut frame) = FRAME.lock() { *frame = Content::full(); }
    if let Ok(mut keys) = KEYS.lock() {
        keys.held.clear();
        keys.queue.clear();
        keys.seeded = false;
    }
    unsafe {
        let _ = KillTimer(hwnd, 1);
        let ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut Host;
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
        HOST.with(|slot| if slot.get() == ptr { slot.set(std::ptr::null_mut()) });
        if let Some(host) = ptr.as_mut() {
            if let Some(controller) = host.controller.take() { let _ = controller.Close(); }
            host.webview = None;
            host.composition = None;
        }
        COMPOSITION.store(false, std::sync::atomic::Ordering::Relaxed);
        let _ = DestroyWindow(hwnd);
        if !ptr.is_null() { drop(Box::from_raw(ptr)); }
    }
    if let Ok(mut regions) = REGIONS.lock() { regions.clear(); }
}

impl Host {
    fn hide(&mut self) {
        if self.shown {
            unsafe { let _ = ShowWindow(self.hwnd, SW_HIDE); }
            self.shown = false;
        }
    }

    fn show(&mut self) {
        if !self.shown {
            unsafe { let _ = ShowWindow(self.hwnd, SW_SHOWNOACTIVATE); }
            self.shown = true;
            self.raise_island();
        }
    }

    fn place_window(&mut self, x: i32, y: i32, w: i32, h: i32, show: bool) {
        self.want_show = show;
        if self.dragging { return; }
        let next = (x, y, w, h);
        if next != self.rect || (show && !self.shown && self.ready) {
            unsafe {
                let _ = SetWindowPos(self.hwnd, HWND_TOPMOST, x, y, w, h, SWP_NOACTIVATE | if show && self.ready { SWP_SHOWWINDOW } else { SWP_NOACTIVATE });
                if let Some(controller) = &self.controller {
                    let _ = controller.SetBounds(RECT { left: 0, top: 0, right: w, bottom: h });
                    let _ = controller.NotifyParentWindowPositionChanged();
                }
            }
            self.rect = next;
            if show && self.ready { self.shown = true; self.raise_island(); }
        }
    }

    fn raise_island(&self) {
        if self.island == 0 { return; }
        unsafe {
            let _ = SetWindowPos(HWND(self.island as *mut c_void), HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
    }

    fn tick(&mut self) {
        let cursor = cursor_pos();
        let down = unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) < 0 };
        let alt = unsafe { GetAsyncKeyState(VK_MENU.0 as i32) < 0 };
        let right = unsafe { GetAsyncKeyState(VK_RBUTTON.0 as i32) < 0 };
        let middle = unsafe { GetAsyncKeyState(VK_MBUTTON.0 as i32) < 0 };
        let over = hit(cursor, self.hwnd, None);
        let body = body_hit(cursor, self.hwnd);
        let locked = self.click_through && !alt;
        if down && !self.was_down && self.free && body && !locked {
            self.dragging = true;
            if let Some(rect) = window_rect(self.hwnd) {
                self.drag = (cursor.0 - rect.left, cursor.1 - rect.top);
            }
        }
        if self.dragging && down {
            let x = cursor.0 - self.drag.0;
            let y = cursor.1 - self.drag.1;
            let size = (self.rect.2, self.rect.3);
            let monitor = monitor_at(cursor);
            let content = FRAME.lock().map(|frame| *frame).unwrap_or(Content::full());
            let (x, y) = if self.edge_peek {
                super::peek_window(x, y, size, content, monitor, 36)
            } else {
                clamp_window(x, y, size, content, monitor)
            };
            unsafe { let _ = SetWindowPos(self.hwnd, HWND_TOPMOST, x, y, size.0, size.1, SWP_NOACTIVATE); }
            self.rect.0 = x;
            self.rect.1 = y;
        }
        if !down && self.dragging {
            self.dragging = false;
            self.moved = Some((self.rect.0, self.rect.1));
        }
        self.was_down = down;
        self.refresh_veil();
        // 锁定且没按 Alt：整窗忽略。否则只在猫和键盘之外忽略。拖动时必须接收点击。
        let ignore = if self.dragging {
            false
        } else if self.click_through && !alt {
            true
        } else {
            !over
        };
        if ignore != self.ignore {
            self.ignore = ignore;
        }
        apply_click_through(self.hwnd, ignore);
        let buttons = u8::from(down) | (u8::from(right) << 1) | (u8::from(middle) << 2);
        let moved = cursor != self.cursor;
        if (moved || buttons != self.buttons) && self.ready {
            if let Some(webview) = &self.webview {
                let (nx, ny) = normalize(cursor, monitor_at(cursor));
                let dx = ((cursor.0 - self.cursor.0) as f64 * 0.004).clamp(-0.16, 0.16);
                let dy = ((cursor.1 - self.cursor.1) as f64 * 0.004).clamp(-0.12, 0.12);
                post(webview, &serde_json::json!({"t":"mouse","nx":nx,"ny":ny,"dx":dx,"dy":dy,"btn":buttons}).to_string());
            }
        }
        self.cursor = cursor;
        self.buttons = buttons;
        self.flush_keys();
    }

    fn publish(&mut self, prefs: &Prefs) {
        let options = options_json(prefs, self.veil);
        if self.ready && options != self.options {
            if let Some(webview) = &self.webview { post(webview, &options); }
            self.options = options;
        }
    }

    fn refresh_veil(&mut self) {
        let now = now_ms();
        if now.saturating_sub(self.password_at) < 250 { return; }
        self.password_at = now;
        self.veil = password_focused(self.hwnd);
    }

    fn flush_keys(&self) {
        poll_keys();
        let Some(webview) = &self.webview else {
            if let Ok(mut keys) = KEYS.lock() { keys.queue.clear(); }
            return;
        };
        let queue = KEYS.lock().ok().map(|mut keys| std::mem::take(&mut keys.queue)).unwrap_or_default();
        for key in queue {
            let named = super::key_name(key.scan, key.extended);
            let (code, left) = named.unwrap_or(("", false));
            let hidden = self.privacy || self.veil;
            post(webview, &serde_json::json!({
                "t": "key",
                "code": super::veiled_key(if hidden { "" } else { code }, hidden),
                "down": key.down,
                "repeat": key.repeat,
                "side": if left { "L" } else { "R" },
            }).to_string());
        }
    }
}

fn pointer_in(cursor: (i32, i32), hwnd: HWND) -> Option<(f64, f64, Vec<[f64; 4]>)> {
    let rect = window_rect(hwnd)?;
    let width = (rect.right - rect.left).max(1) as f64;
    let height = (rect.bottom - rect.top).max(1) as f64;
    let regions = REGIONS.lock().ok()?.clone();
    if regions.is_empty() { return None; }
    Some((((cursor.0 - rect.left) as f64 / width), ((cursor.1 - rect.top) as f64 / height), regions))
}

fn hit(cursor: (i32, i32), hwnd: HWND, only: Option<usize>) -> bool {
    let Some((x, y, regions)) = pointer_in(cursor, hwnd) else { return false };
    let inside = |region: &[f64; 4]| x >= region[0] && y >= region[1] && x <= region[0] + region[2] && y <= region[1] + region[3];
    match only {
        Some(index) => regions.get(index).is_some_and(inside),
        None => regions.iter().any(inside),
    }
}

fn body_hit(cursor: (i32, i32), hwnd: HWND) -> bool {
    pointer_in(cursor, hwnd).is_some_and(|(x, y, regions)| super::can_drag(&regions, x, y))
}

fn cursor_pos() -> (i32, i32) {
    let mut point = POINT::default();
    unsafe { let _ = GetCursorPos(&mut point); }
    (point.x, point.y)
}

fn window_rect(hwnd: HWND) -> Option<RECT> {
    let mut rect = RECT::default();
    unsafe { GetWindowRect(hwnd, &mut rect).ok()? };
    Some(rect)
}

fn monitor_at(cursor: (i32, i32)) -> Px {
    unsafe {
        let monitor = MonitorFromPoint(POINT { x: cursor.0, y: cursor.1 }, MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..MONITORINFO::default() };
        if GetMonitorInfoW(monitor, &mut info).as_bool() {
            return Px { left: info.rcMonitor.left, top: info.rcMonitor.top, right: info.rcMonitor.right, bottom: info.rcMonitor.bottom };
        }
    }
    Px { left: 0, top: 0, right: 1920, bottom: 1080 }
}

fn normalize(cursor: (i32, i32), monitor: Px) -> (f64, f64) {
    let width = (monitor.right - monitor.left).max(1) as f64;
    let height = (monitor.bottom - monitor.top).max(1) as f64;
    (((cursor.0 - monitor.left) as f64 / width).clamp(0.0, 1.0), ((cursor.1 - monitor.top) as f64 / height).clamp(0.0, 1.0))
}

fn apply_click_through(hwnd: HWND, ignore: bool) {
    unsafe {
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let layered = WS_EX_LAYERED.0 as isize;
        let transparent = WS_EX_TRANSPARENT.0 as isize;
        let next = if ignore { ex | layered | transparent } else { ex & !transparent };
        if next != ex {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next);
            // 不调用 SetLayeredWindowAttributes。那一步会把 WebView2 的逐像素画面清掉。
            let _ = SetWindowPos(hwnd, None, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
        }
    }
}

fn near_rect(cursor: (i32, i32), x: i32, y: i32, w: i32, h: i32, pad: i32) -> bool {
    cursor.0 >= x - pad && cursor.0 <= x + w + pad && cursor.1 >= y - pad && cursor.1 <= y + h + pad
}

fn near_window(cursor: (i32, i32), hwnd: HWND, pad: i32) -> bool {
    let Some(rect) = window_rect(hwnd) else { return false };
    cursor.0 >= rect.left - pad && cursor.0 <= rect.right + pad && cursor.1 >= rect.top - pad && cursor.1 <= rect.bottom + pad
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|time| time.as_millis() as u64).unwrap_or(0)
}

fn password_focused(pet: HWND) -> bool {
    unsafe {
        let foreground = GetForegroundWindow();
        if foreground.0.is_null() || foreground == pet || IsChild(pet, foreground).as_bool() { return false; }
        let mut info = GUITHREADINFO { cbSize: std::mem::size_of::<GUITHREADINFO>() as u32, ..GUITHREADINFO::default() };
        let thread = GetWindowThreadProcessId(foreground, None);
        if GetGUIThreadInfo(thread, &mut info).is_err() { return false; }
        let focus = info.hwndFocus;
        if focus.0.is_null() || focus == pet || IsChild(pet, focus).as_bool() { return false; }
        if GetWindowLongW(focus, GWL_STYLE) & 0x0020 != 0 { return true; }
        uia_password(focus)
    }
}

fn uia_password(hwnd: HWND) -> bool {
    use std::cell::RefCell;
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    use windows::Win32::UI::Accessibility::{CUIAutomation, IUIAutomation};
    thread_local! {
        static UI: RefCell<Option<IUIAutomation>> = RefCell::new(None);
    }
    UI.with(|slot| {
        let mut ui = slot.borrow_mut();
        if ui.is_none() {
            *ui = unsafe { CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok() };
        }
        let Some(ui) = ui.as_ref() else { return false };
        unsafe {
            let Ok(element) = ui.ElementFromHandle(hwnd) else { return false };
            element.CurrentIsPassword().ok().is_some_and(|value| value.as_bool())
        }
    })
}

fn post(webview: &ICoreWebView2, json: &str) {
    let wide = wide(json);
    unsafe { let _ = webview.PostWebMessageAsJson(PCWSTR(wide.as_ptr())); }
}

fn wide(text: &str) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    std::ffi::OsStr::new(text).encode_wide().chain(std::iter::once(0)).collect()
}

fn assets_dir() -> std::io::Result<std::path::PathBuf> {
    let dir = crate::model::config_dir().join("deskpet");
    std::fs::create_dir_all(&dir)?;
    write_same(&dir.join("three.min.js"), include_bytes!("../assets/deskpet/three.min.js"))?;
    write_same(&dir.join("7paws.js"), include_bytes!("../assets/deskpet/7paws.js"))?;
    write_same(&dir.join("7paws-duck.js"), include_bytes!("../assets/deskpet/7paws-duck.js"))?;
    write_same(&dir.join("dog.js"), include_bytes!("../assets/deskpet/dog.js"))?;
    write_same(&dir.join("GLTFLoader.js"), include_bytes!("../assets/deskpet/GLTFLoader.js"))?;
    write_same(&dir.join("pets.json"), include_bytes!("../assets/deskpet/pets.json"))?;
    write_same(&dir.join("host.js"), include_bytes!("../assets/deskpet/host.js"))?;
    write_same(&dir.join("index.html"), include_bytes!("../assets/deskpet/index.html"))?;
    write_same(&dir.join("LICENSE-7paws.txt"), include_bytes!("../assets/deskpet/LICENSE-7paws.txt"))?;
    write_same(&dir.join("LICENSE-shiba.txt"), include_bytes!("../assets/deskpet/LICENSE-shiba.txt"))?;
    std::fs::create_dir_all(dir.join("models"))?;
    std::fs::create_dir_all(dir.join("sfx"))?;
    write_same(&dir.join("models").join("shiba-inu.glb"), include_bytes!("../assets/deskpet/models/shiba-inu.glb"))?;
    write_same(&dir.join("sfx").join("key.wav"), include_bytes!("../assets/deskpet/sfx/key.wav"))?;
    write_same(&dir.join("sfx").join("mouse.wav"), include_bytes!("../assets/deskpet/sfx/mouse.wav"))?;
    write_same(&dir.join("sfx").join("purr.wav"), include_bytes!("../assets/deskpet/sfx/purr.wav"))?;
    Ok(dir)
}

fn write_same(path: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    if std::fs::read(path).ok().as_deref() != Some(bytes) { std::fs::write(path, bytes)?; }
    Ok(())
}

fn set_error(message: &str) {
    if let Ok(mut error) = ERROR.lock() { *error = message.to_string(); }
}

fn host_ptr() -> *mut Host {
    HOST.with(|slot| slot.get())
}

fn with_host<T>(f: impl FnOnce(&mut Host) -> T) -> Option<T> {
    if BUSY.with(|busy| busy.get()) { return None; }
    let ptr = host_ptr();
    if ptr.is_null() { return None; }
    BUSY.with(|busy| busy.set(true));
    let value = unsafe { f(&mut *ptr) };
    BUSY.with(|busy| busy.set(false));
    Some(value)
}

/// 全局键盘钩子挂在界面线程上，这一帧一旦卡住超过系统时限，钩子会被卸掉，之后按键全部丢失。
/// 每帧直接看按键状态，按下和松开各记一次。
fn poll_keys() {
    let mut now = Vec::new();
    let mut consider = |vk: u16| {
        if unsafe { GetAsyncKeyState(vk as i32) } < 0 { now.push(u32::from(vk)); }
    };
    for vk in [0x08, 0x09, 0x0D, 0x14, 0x1B, 0x20] { consider(vk); }
    for vk in 0x21..=0x28 { consider(vk); }
    for vk in 0x2D..=0x2E { consider(vk); }
    for vk in 0x30..=0x39 { consider(vk); }
    for vk in 0x41..=0x5A { consider(vk); }
    for vk in 0x5B..=0x5C { consider(vk); }
    for vk in 0x60..=0x6F { consider(vk); }
    for vk in 0x70..=0x7B { consider(vk); }
    for vk in [0xA0, 0xA1, 0xA2, 0xA3] { consider(vk); }
    for vk in [0xBA, 0xBB, 0xBC, 0xBD, 0xBE, 0xBF, 0xC0, 0xDB, 0xDC, 0xDD, 0xDE] { consider(vk); }
    for vk in [0x13, 0x2C, 0x5D, 0x90, 0x91, 0xAD, 0xAE, 0xAF, 0xB7] { consider(vk); }
    let Ok(mut keys) = KEYS.lock() else { return };
    if !keys.seeded {
        keys.held = now;
        keys.seeded = true;
        return;
    }
    let previous = keys.held.clone();
    for vk in &previous {
        if !now.contains(vk) {
            if let Some((scan, extended)) = scan_of(*vk) {
                keys.queue.push(Queued { scan, extended, down: false, repeat: false });
            }
        }
    }
    for vk in &now {
        if !previous.contains(vk) {
            if let Some((scan, extended)) = scan_of(*vk) {
                keys.queue.push(Queued { scan, extended, down: true, repeat: false });
            }
        }
    }
    if keys.queue.len() > 64 {
        let drop = keys.queue.len() - 32;
        keys.queue.drain(0..drop);
    }
    keys.held = now;
}

fn scan_of(vk: u32) -> Option<(u32, bool)> {
    let mapped = unsafe { MapVirtualKeyW(vk, MAPVK_VK_TO_VSC_EX) };
    let scan = mapped & 0xFF;
    if scan == 0 { return None; }
    Some((scan, mapped & 0xFF00 != 0))
}

unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    match msg {
        WM_MOUSEACTIVATE => return LRESULT(MA_NOACTIVATE as isize),
        WM_TIMER => { with_host(|host| { if host.hwnd == hwnd { host.tick(); } }); }
        _ => {}
    }
    DefWindowProcW(hwnd, msg, wp, lp)
}
