//! 岛外桌宠。画面来自 MIT 许可的 7paws 场景，窗口和设置都属于云屿。
//!
//! 开关关闭时不创建窗口。打开后是一扇独立的透明置顶窗：贴在岛的内侧，或自由放在桌面上。

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use crate::model::Dock;

#[path = "desk_pet_scene.rs"]
mod scene;

/// 屏幕上的物理像素矩形，右下角不包含在内。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Px {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

/// 这一帧岛的位置。`show` 为假时只藏窗口，不销毁。
#[derive(Clone, Copy, Debug)]
pub struct Anchor {
    pub origin: (i32, i32),
    pub ppp: f32,
    pub dock: Dock,
    pub canvas: (f32, f32),
    pub pill: (f32, f32),
    pub edge_gap: f32,
    pub monitor: Px,
    pub island: isize,
    pub show: bool,
}

#[derive(Clone, Debug)]
pub struct Prefs {
    pub enabled: bool,
    pub free: bool,
    pub scale: u32,
    pub opacity: u32,
    pub coat: String,
    /// 真表示 108 键全配列。旧设置里的 `104` 同样算打开。
    pub layout_104: bool,
    pub character: String,
    /// `3d` 手办或 `2d` 扁平。
    pub engine: String,
    pub fur: bool,
    pub labels: bool,
    pub privacy: bool,
    pub left_mouse: bool,
    pub sleep: bool,
    pub sleep_mins: u32,
    pub purr: bool,
    pub purr_sleep: bool,
    /// 打得太快、乱按、摸太久或被吵醒时生气，并用尾巴捶桌。
    pub annoy: bool,
    pub click_through: bool,
    pub edge_peek: bool,
    pub viewer: bool,
    pub key_sound: bool,
    pub mouse_sound: bool,
    /// `cat` 或 `duck`。`dog` 先不开放，读到旧值时回到猫。
    pub species: String,
    pub x: Option<i32>,
    pub y: Option<i32>,
    /// 暂停监听的全局快捷键。空着表示不绑定。暂停本身不写入配置。
    pub pause_hotkey: String,
}

pub const SPECIES: [(&str, &str); 2] = [
    ("cat", "猫"),
    ("duck", "鸭"),
];

pub const CHARACTERS: [(&str, &str); 4] = [
    ("classic", "原版"),
    ("round", "圆脸"),
    ("slim", "细长"),
    ("loaf", "矮胖"),
];

pub const COATS: [(&str, &str); 6] = [
    ("tuxedo", "奶牛"),
    ("orange", "橘猫"),
    ("tabby", "虎斑"),
    ("calico", "三花"),
    ("white", "白猫"),
    ("blue", "蓝猫"),
];

pub const DUCK_COATS: [(&str, &str); 6] = [
    ("yellow", "小黄鸭"),
    ("white", "小白鸭"),
    ("khaki", "焦糖鸭"),
    ("mint", "薄荷鸭"),
    ("pink", "樱花鸭"),
    ("blue", "蓝莓鸭"),
];

impl Default for Prefs {
    fn default() -> Self {
        Self {
            enabled: false,
            free: false,
            scale: 40,
            opacity: 100,
            coat: "tuxedo".into(),
            layout_104: false,
            character: "classic".into(),
            engine: "3d".into(),
            fur: true,
            labels: true,
            privacy: false,
            left_mouse: false,
            sleep: true,
            sleep_mins: 5,
            purr: true,
            purr_sleep: false,
            annoy: true,
            click_through: false,
            edge_peek: true,
            viewer: false,
            key_sound: true,
            mouse_sound: true,
            species: "cat".into(),
            x: None,
            y: None,
            pause_hotkey: String::new(),
        }
    }
}

impl Prefs {
    pub fn normalize(&mut self) {
        self.scale = snap_percent(self.scale);
        self.opacity = snap_opacity(self.opacity);
        self.species = normalize_species(&self.species).to_string();
        self.coat = normalize_coat_for(&self.species, &self.coat).to_string();
        self.character = normalize_character(&self.character).to_string();
        self.engine = if self.engine == "2d" { "2d".into() } else { "3d".into() };
        self.sleep_mins = self.sleep_mins.clamp(1, 120);
        self.pause_hotkey = self.pause_hotkey.trim().to_string();
    }

    pub fn apply_kv(&mut self, key: &str, value: &str) -> bool {
        match key {
            "desk_pet" => self.enabled = value != "0",
            "desk_pet_free" => self.free = value == "1",
            "desk_pet_scale" => self.scale = value.parse().unwrap_or(40),
            "desk_pet_opacity" => self.opacity = value.parse().unwrap_or(100),
            "desk_pet_edge_peek" => self.edge_peek = value != "0",
            "desk_pet_viewer" => self.viewer = value == "1",
            "desk_pet_key_sound" => self.key_sound = value != "0",
            "desk_pet_mouse_sound" => self.mouse_sound = value != "0",
            "desk_pet_species" => self.species = value.to_string(),
            "desk_pet_coat" => self.coat = value.to_string(),
            "desk_pet_layout" => self.layout_104 = value == "108" || value == "104",
            "desk_pet_character" => self.character = value.to_string(),
            "desk_pet_engine" => self.engine = value.to_string(),
            "desk_pet_fur" => self.fur = value != "0",
            "desk_pet_labels" => self.labels = value != "0",
            "desk_pet_privacy" => self.privacy = value == "1",
            "desk_pet_left_mouse" => self.left_mouse = value == "1",
            "desk_pet_sleep" => self.sleep = value != "0",
            "desk_pet_sleep_mins" => self.sleep_mins = value.parse().unwrap_or(5),
            "desk_pet_purr" => self.purr = value != "0",
            "desk_pet_purr_sleep" => self.purr_sleep = value == "1",
            "desk_pet_annoy" => self.annoy = value != "0",
            "desk_pet_click_through" => self.click_through = value == "1",
            "desk_pet_x" => self.x = value.parse().ok(),
            "desk_pet_y" => self.y = value.parse().ok(),
            "desk_pet_pause_hotkey" => self.pause_hotkey = value.to_string(),
            _ => return false,
        }
        true
    }

    pub fn kv(&self) -> [(&'static str, String); 26] {
        let on = |value: bool| if value { "1".to_string() } else { "0".to_string() };
        [
            ("desk_pet", on(self.enabled)),
            ("desk_pet_free", on(self.free)),
            ("desk_pet_scale", snap_percent(self.scale).to_string()),
            ("desk_pet_opacity", snap_opacity(self.opacity).to_string()),
            ("desk_pet_coat", normalize_coat_for(&self.species, &self.coat).to_string()),
            ("desk_pet_layout", if self.layout_104 { "108".into() } else { "65".into() }),
            ("desk_pet_character", normalize_character(&self.character).to_string()),
            ("desk_pet_engine", if self.engine == "2d" { "2d".into() } else { "3d".into() }),
            ("desk_pet_fur", on(self.fur)),
            ("desk_pet_labels", on(self.labels)),
            ("desk_pet_privacy", on(self.privacy)),
            ("desk_pet_left_mouse", on(self.left_mouse)),
            ("desk_pet_sleep", on(self.sleep)),
            ("desk_pet_sleep_mins", self.sleep_mins.clamp(1, 120).to_string()),
            ("desk_pet_purr", on(self.purr)),
            ("desk_pet_purr_sleep", on(self.purr_sleep)),
            ("desk_pet_annoy", on(self.annoy)),
            ("desk_pet_click_through", on(self.click_through)),
            ("desk_pet_edge_peek", on(self.edge_peek)),
            ("desk_pet_viewer", on(self.viewer)),
            ("desk_pet_key_sound", on(self.key_sound)),
            ("desk_pet_mouse_sound", on(self.mouse_sound)),
            ("desk_pet_species", normalize_species(&self.species).to_string()),
            ("desk_pet_x", self.x.map(|v| v.to_string()).unwrap_or_default()),
            ("desk_pet_y", self.y.map(|v| v.to_string()).unwrap_or_default()),
            ("desk_pet_pause_hotkey", self.pause_hotkey.trim().to_string()),
        ]
    }
}

pub fn snap_percent(value: u32) -> u32 {
    let value = value.clamp(10, 150);
    (((value + 2) / 5) * 5).clamp(10, 150)
}

pub fn coats_for(species: &str) -> &'static [(&'static str, &'static str)] {
    if normalize_species(species) == "duck" { &DUCK_COATS } else { &COATS }
}

pub fn coat_index(id: &str) -> usize {
    coat_index_for("cat", id)
}

pub fn coat_index_for(species: &str, id: &str) -> usize {
    coats_for(species).iter().position(|(coat, _)| *coat == id).unwrap_or(0)
}

pub fn normalize_coat(id: &str) -> &'static str {
    normalize_coat_for("cat", id)
}

pub fn normalize_coat_for(species: &str, id: &str) -> &'static str {
    coats_for(species)[coat_index_for(species, id)].0
}

pub fn character_index(id: &str) -> usize {
    CHARACTERS.iter().position(|(character, _)| *character == id).unwrap_or(0)
}

pub fn normalize_character(id: &str) -> &'static str {
    CHARACTERS[character_index(id)].0
}

pub fn species_index(id: &str) -> usize {
    SPECIES.iter().position(|(species, _)| *species == id).unwrap_or(0)
}

pub fn normalize_species(id: &str) -> &'static str {
    SPECIES[species_index(id)].0
}

pub fn snap_opacity(value: u32) -> u32 {
    (((value.clamp(20, 100) + 2) / 5) * 5).clamp(20, 100)
}

/// 拖向左缘或右缘时判断要不要贴边偷看。四个角和上下边不算。
/// 窗口探出超过自身宽度的 24%，或者光标贴在边上（8 像素内）且窗口已探出 8%，才算这一侧。
pub fn detect_peek_edge(cursor_x: i32, cursor_y: i32, win_x: i32, win_w: i32, monitor: Px) -> &'static str {
    let wx = monitor.left;
    let wy = monitor.top;
    let wr = monitor.right;
    let wb = monitor.bottom;
    let left_push = wx - win_x;
    let right_push = (win_x + win_w) - wr;
    let deep = ((win_w as f64) * 0.24).round() as i32;
    let mild = ((win_w as f64) * 0.08).round() as i32;
    let corner = 120;
    let near_left = cursor_x - wx < corner;
    let near_right = wr - cursor_x < corner;
    let near_top = cursor_y - wy < corner;
    let near_bottom = wb - cursor_y < corner;
    if (near_left || near_right) && (near_top || near_bottom) {
        return "none";
    }
    if (cursor_x <= wx + 8 && left_push >= mild) || left_push >= deep {
        return "left";
    }
    if (cursor_x >= wr - 8 && right_push >= mild) || right_push >= deep {
        return "right";
    }
    "none"
}

/// 松手后窗口整扇贴住这一侧，上下位置保持，并且仍在这块屏幕里面。
pub fn snap_peek_window(edge: &str, pos_y: i32, win_w: i32, win_h: i32, monitor: Px) -> Option<(i32, i32)> {
    let max_y = (monitor.bottom - win_h).max(monitor.top);
    let y = pos_y.clamp(monitor.top, max_y);
    match edge {
        "left" => Some((monitor.left, y)),
        "right" => Some((monitor.right - win_w, y)),
        _ => None,
    }
}

/// 拖动时窗口跟着光标走，可以越过屏幕接缝，也可以从整台桌面的外缘再探出一整窗。
pub fn loose_drag(x: i32, y: i32, size: (i32, i32), screen: Px) -> (i32, i32) {
    let max_y = (screen.bottom - size.1).max(screen.top);
    (x.clamp(screen.left - size.0, screen.right), y.clamp(screen.top, max_y))
}

/// 自由放置可以再探出一截，屏幕里至少留 `sliver` 像素的内容。
pub fn peek_window(x: i32, y: i32, size: (i32, i32), content: Content, monitor: Px, sliver: i32) -> (i32, i32) {
    let content = content.normalized().unwrap_or(Content::full());
    let sliver = sliver.max(1);
    let (left, right) = content_span(size.0, content.x, content.w);
    let (top, bottom) = content_span(size.1, content.y, content.h);
    let limits = (
        monitor.left + sliver - right,
        monitor.right - sliver - left,
        monitor.top + sliver - bottom,
        monitor.bottom - sliver - top,
    );
    clamp_limits(x, y, limits)
}

/// 密码框打开时只告诉桌宠左右手，不带具体按键。
pub fn veiled_key<'a>(code: &'a str, veil: bool) -> &'a str {
    if veil { "" } else { code }
}

static MOOD: Mutex<String> = Mutex::new(String::new());

pub fn set_mood(mood: &str) {
    if let Ok(mut slot) = MOOD.lock() {
        if slot.as_str() != mood { *slot = mood.to_string(); }
    }
}

pub fn mood_now() -> String {
    MOOD.lock().map(|slot| slot.clone()).unwrap_or_default()
}

static PAUSED: AtomicBool = AtomicBool::new(false);
static ADMIN_RESTART: AtomicBool = AtomicBool::new(false);
static ACT: std::sync::LazyLock<Mutex<(scene::PerformanceLatch, scene::Performance)>> = std::sync::LazyLock::new(|| Mutex::new((scene::PerformanceLatch::default(), scene::Performance::Idle)));

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Activity {
    pub music: bool,
    pub track: String,
    pub offwork: &'static str,
    pub offwork_remain: i32,
    pub focus: &'static str,
    pub health: &'static str,
}

static ACTIVITY: std::sync::LazyLock<Mutex<Activity>> = std::sync::LazyLock::new(|| Mutex::new(Activity::default()));
static DEMO_RUN: std::sync::LazyLock<Mutex<Option<std::time::Instant>>> = std::sync::LazyLock::new(|| Mutex::new(None));

pub fn start_offwork_demo() {
    if let Ok(mut slot) = DEMO_RUN.lock() {
        *slot = Some(std::time::Instant::now());
    }
}

pub fn stop_offwork_demo() {
    if let Ok(mut slot) = DEMO_RUN.lock() {
        *slot = None;
    }
}

/// 返回正在试看时的 `(offwork阶段, 倒计时秒数)`；未试看或播完返回 `None`。
pub fn offwork_demo_state() -> Option<(&'static str, i32)> {
    let mut slot = DEMO_RUN.lock().ok()?;
    let started = (*slot)?;
    let elapsed = started.elapsed().as_secs_f32();
    if elapsed < 3.0 {
        Some(("ready_run", (8.0 - elapsed).ceil().clamp(6.0, 8.0) as i32))
    } else if elapsed < 8.0 {
        Some(("sprint", (8.0 - elapsed).ceil().clamp(1.0, 5.0) as i32))
    } else if elapsed < 12.5 {
        Some(("away", 0))
    } else if elapsed < 17.4 {
        Some(("portal_out", 0))
    } else if elapsed < 19.2 {
        Some(("crawl_back", 0))
    } else {
        *slot = None;
        None
    }
}

pub fn offwork_run_active() -> bool {
    let act = activity_now();
    matches!(act.offwork, "ready_run" | "sprint" | "away" | "portal_out" | "crawl_back")
}

pub fn set_activity(next: Activity) {
    if let Ok(mut slot) = ACTIVITY.lock() {
        if *slot != next { *slot = next; }
    }
}

pub fn activity_now() -> Activity {
    ACTIVITY.lock().map(|slot| slot.clone()).unwrap_or_default()
}

pub fn paused() -> bool { PAUSED.load(Ordering::Relaxed) }

pub fn set_paused(paused: bool) { PAUSED.store(paused, Ordering::Relaxed); }

pub fn toggle_paused() { PAUSED.fetch_xor(true, Ordering::Relaxed); }

pub fn request_admin_restart() { ADMIN_RESTART.store(true, Ordering::Relaxed); }

pub fn take_admin_restart() -> bool { ADMIN_RESTART.swap(false, Ordering::Relaxed) }

/// 把会话页第一行收成猫这一帧要演的动作。同一次正在跑共用一只钟，完成和报错过一会儿就收回。
pub fn set_session(id: &str, source: &str, phase: &str, step: &str) {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|time| time.as_millis() as u64).unwrap_or(0);
    if let Ok(mut slot) = ACT.lock() {
        let next = scene::present(&mut slot.0, now, id, source, phase, step);
        if slot.1 != next { slot.1 = next; }
    }
}

pub fn act_now() -> scene::Performance {
    ACT.lock().map(|slot| slot.1.clone()).unwrap_or(scene::Performance::Idle)
}

pub fn self_elevated() -> bool {
    #[cfg(windows)]
    { host::self_elevated() }
    #[cfg(not(windows))]
    { false }
}

pub fn restart_elevated() -> bool {
    #[cfg(windows)]
    { host::restart_elevated() }
    #[cfg(not(windows))]
    { false }
}

pub fn stage_now() -> (bool, bool, String) {
    #[cfg(windows)]
    { host::stage_now() }
    #[cfg(not(windows))]
    { (false, false, String::new()) }
}

/// 逻辑像素。40% 的 65% 键盘是 264×192，用来贴在 30 像素高的药丸旁边。
pub fn logical_size(layout_104: bool, percent: u32) -> (f32, f32) {
    let scale = snap_percent(percent) as f32 / 100.0;
    let (width, height) = if layout_104 { (740.0, 520.0) } else { (660.0, 480.0) };
    (width * scale, height * scale)
}

pub fn pill_px(origin: (i32, i32), ppp: f32, dock: Dock, canvas: (f32, f32), size: (f32, f32), gap: f32) -> Px {
    let ppp = if ppp.is_finite() && ppp > 0.0 { ppp } else { 1.0 };
    let (canvas_w, canvas_h) = canvas;
    let (width, height) = size;
    let (x, y) = match dock {
        Dock::Left => (gap, (canvas_h - height) / 2.0),
        Dock::Right => (canvas_w - gap - width, (canvas_h - height) / 2.0),
        Dock::Top => ((canvas_w - width) / 2.0, gap),
    };
    let px = |value: f32| origin.0 + (value * ppp).round() as i32;
    let py = |value: f32| origin.1 + (value * ppp).round() as i32;
    Px { left: px(x), top: py(y), right: px(x + width), bottom: py(y + height) }
}

/// 猫、键盘和鼠标在窗口里的范围，相对窗口宽高的 0 到 1。其余是透明边，可以探出屏幕。
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Content {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Content {
    pub const fn full() -> Self { Self { x: 0.0, y: 0.0, w: 1.0, h: 1.0 } }

    pub fn normalized(self) -> Option<Self> {
        if ![self.x, self.y, self.w, self.h].into_iter().all(|value| value.is_finite()) { return None; }
        let x = self.x.clamp(0.0, 1.0);
        let y = self.y.clamp(0.0, 1.0);
        let w = self.w.clamp(0.0, 1.0 - x);
        let h = self.h.clamp(0.0, 1.0 - y);
        (w >= 0.2 && h >= 0.2).then_some(Self { x, y, w, h })
    }
}

fn content_span(size: i32, start: f64, length: f64) -> (i32, i32) {
    let begin = (start * size as f64).round() as i32;
    let end = ((start + length) * size as f64).round() as i32;
    (begin, end.max(begin + 1))
}

fn window_limits(size: (i32, i32), content: Content, monitor: Px) -> (i32, i32, i32, i32) {
    let content = content.normalized().unwrap_or(Content::full());
    let (left, right) = content_span(size.0, content.x, content.w);
    let (top, bottom) = content_span(size.1, content.y, content.h);
    (monitor.left - left, monitor.right - right, monitor.top - top, monitor.bottom - bottom)
}

fn clamp_limits(x: i32, y: i32, limits: (i32, i32, i32, i32)) -> (i32, i32) {
    let (min_x, max_x, min_y, max_y) = limits;
    (if min_x > max_x { min_x } else { x.clamp(min_x, max_x) }, if min_y > max_y { min_y } else { y.clamp(min_y, max_y) })
}

/// 让内容留在屏幕内。窗口原点可以探出屏幕，透明边跟着出去。
pub fn clamp_window(x: i32, y: i32, size: (i32, i32), content: Content, monitor: Px) -> (i32, i32) {
    clamp_limits(x, y, window_limits(size, content, monitor))
}

/// 原先整窗贴着屏幕边时，改成让猫和键盘贴边。屏幕中间的位置不动。
fn settle_window(x: i32, y: i32, size: (i32, i32), content: Content, monitor: Px) -> (i32, i32) {
    let full = window_limits(size, Content::full(), monitor);
    let next = window_limits(size, content, monitor);
    let x = if x == full.1 { next.1 } else if x == full.0 { next.0 } else { x };
    let y = if y == full.3 { next.3 } else if y == full.2 { next.2 } else { y };
    clamp_limits(x, y, next)
}

fn content_inside(origin: (i32, i32), size: (i32, i32), content: Content, monitor: Px) -> bool {
    let (left, right) = content_span(size.0, content.x, content.w);
    let (top, bottom) = content_span(size.1, content.y, content.h);
    origin.0 + left >= monitor.left && origin.1 + top >= monitor.top && origin.0 + right <= monitor.right && origin.1 + bottom <= monitor.bottom
}

/// 贴在岛的内侧。缝算到猫和键盘的边缘，不把透明边算进去。这一侧放不下就换到另一侧。
pub fn docked_origin(island: Px, size: (i32, i32), content: Content, monitor: Px, gap: i32, prefer_right: bool) -> (i32, i32) {
    let content = content.normalized().unwrap_or(Content::full());
    let (left, right) = content_span(size.0, content.x, content.w);
    let beside = |on_right: bool| {
        let x = if on_right { island.right + gap - left } else { island.left - gap - right };
        (x, island.top)
    };
    let primary = beside(prefer_right);
    let secondary = beside(!prefer_right);
    if content_inside(primary, size, content, monitor) { primary }
    else if content_inside(secondary, size, content, monitor) { secondary }
    else { clamp_window(primary.0, primary.1, size, content, monitor) }
}

/// 算出这一帧窗口的物理位置。自由放置第一次出现时，把当时贴岛的位置记下来。
pub fn place(prefs: &mut Prefs, anchor: &Anchor, content: Content, free_monitor: Px) -> (i32, i32, i32, i32, bool) {
    let ppp = if anchor.ppp.is_finite() && anchor.ppp > 0.0 { anchor.ppp } else { 1.0 };
    let logical = logical_size(prefs.layout_104, prefs.scale);
    let size = ((logical.0 * ppp).round() as i32, (logical.1 * ppp).round() as i32);
    let island = pill_px(anchor.origin, ppp, anchor.dock, anchor.canvas, anchor.pill, anchor.edge_gap);
    let gap = (8.0 * ppp).round() as i32;
    let prefer_right = anchor.dock == Dock::Left;
    let docked = docked_origin(island, size, content, anchor.monitor, gap, prefer_right);
    let mut changed = false;
    let (x, y) = if prefs.free {
        if prefs.x.is_none() || prefs.y.is_none() {
            prefs.x = Some(docked.0);
            prefs.y = Some(docked.1);
            changed = true;
        }
        let stored = (prefs.x.unwrap_or(docked.0), prefs.y.unwrap_or(docked.1));
        let clamped = if prefs.edge_peek {
            clamp_window(stored.0, stored.1, size, content, free_monitor)
        } else {
            settle_window(stored.0, stored.1, size, content, free_monitor)
        };
        if prefs.x != Some(clamped.0) || prefs.y != Some(clamped.1) {
            prefs.x = Some(clamped.0);
            prefs.y = Some(clamped.1);
            changed = true;
        }
        clamped
    } else {
        docked
    };
    (x, y, size.0.max(1), size.1.max(1), changed)
}

fn message_value(text: &str) -> Option<serde_json::Value> {
    let value: serde_json::Value = serde_json::from_str(text).ok()?;
    match value {
        serde_json::Value::String(inner) => serde_json::from_str(&inner).ok(),
        other => Some(other),
    }
}

/// 命中区消息。页面可能把 JSON 再包成一层字符串。
pub fn parse_regions(text: &str) -> Option<Vec<[f64; 4]>> {
    let value = message_value(text)?;
    if value.get("t").and_then(|item| item.as_str()) != Some("hit") { return None; }
    serde_json::from_value(value.get("r")?.clone()).ok()
}

/// 内容范围。太小或不是数字就丢掉，避免把窗口放到屏幕外面。
pub fn parse_frame(text: &str) -> Option<Content> {
    let value = message_value(text)?;
    if value.get("t").and_then(|item| item.as_str()) != Some("frame") { return None; }
    let raw: [f64; 4] = serde_json::from_value(value.get("r")?.clone()).ok()?;
    Content { x: raw[0], y: raw[1], w: raw[2], h: raw[3] }.normalized()
}

/// 头以外的区域（身体、尾巴、键盘、鼠标）可以拖。头和身体重叠时仍算身体，避免只能点到键盘才拖得动。
pub fn can_drag(regions: &[[f64; 4]], x: f64, y: f64) -> bool {
    let inside = |region: &[f64; 4]| {
        x >= region[0] && y >= region[1] && x <= region[0] + region[2] && y <= region[1] + region[3]
    };
    regions.iter().skip(1).any(inside)
}

/// 扫描码对应的 DOM code，以及这一键算左手还是右手。扫不到的键仍让猫抬一下爪。
pub fn key_name(scan: u32, extended: bool) -> Option<(&'static str, bool)> {
    if scan == 0 { return None; }
    let (code, left) = match (extended, scan) {
        (false, 0x29) => ("Backquote", true),
        (false, 0x02) => ("Digit1", true),
        (false, 0x03) => ("Digit2", true),
        (false, 0x04) => ("Digit3", true),
        (false, 0x05) => ("Digit4", true),
        (false, 0x06) => ("Digit5", true),
        (false, 0x07) => ("Digit6", false),
        (false, 0x08) => ("Digit7", false),
        (false, 0x09) => ("Digit8", false),
        (false, 0x0A) => ("Digit9", false),
        (false, 0x0B) => ("Digit0", false),
        (false, 0x0C) => ("Minus", false),
        (false, 0x0D) => ("Equal", false),
        (false, 0x0E) => ("Backspace", false),
        (false, 0x0F) => ("Tab", true),
        (false, 0x10) => ("KeyQ", true),
        (false, 0x11) => ("KeyW", true),
        (false, 0x12) => ("KeyE", true),
        (false, 0x13) => ("KeyR", true),
        (false, 0x14) => ("KeyT", true),
        (false, 0x15) => ("KeyY", false),
        (false, 0x16) => ("KeyU", false),
        (false, 0x17) => ("KeyI", false),
        (false, 0x18) => ("KeyO", false),
        (false, 0x19) => ("KeyP", false),
        (false, 0x1A) => ("BracketLeft", false),
        (false, 0x1B) => ("BracketRight", false),
        (false, 0x2B) => ("Backslash", false),
        (false, 0x1C) => ("Enter", false),
        (true, 0x1C) => ("NumpadEnter", false),
        (false, 0x3A) => ("CapsLock", true),
        (false, 0x1E) => ("KeyA", true),
        (false, 0x1F) => ("KeyS", true),
        (false, 0x20) => ("KeyD", true),
        (false, 0x21) => ("KeyF", true),
        (false, 0x22) => ("KeyG", true),
        (false, 0x23) => ("KeyH", false),
        (false, 0x24) => ("KeyJ", false),
        (false, 0x25) => ("KeyK", false),
        (false, 0x26) => ("KeyL", false),
        (false, 0x27) => ("Semicolon", false),
        (false, 0x28) => ("Quote", false),
        (false, 0x2A) => ("ShiftLeft", true),
        (false, 0x2C) => ("KeyZ", true),
        (false, 0x2D) => ("KeyX", true),
        (false, 0x2E) => ("KeyC", true),
        (false, 0x2F) => ("KeyV", true),
        (false, 0x30) => ("KeyB", true),
        (false, 0x31) => ("KeyN", false),
        (false, 0x32) => ("KeyM", false),
        (false, 0x33) => ("Comma", false),
        (false, 0x34) => ("Period", false),
        (false, 0x35) => ("Slash", false),
        (true, 0x35) => ("NumpadDivide", false),
        (false, 0x36) => ("ShiftRight", false),
        (false, 0x1D) => ("ControlLeft", true),
        (true, 0x1D) => ("ControlRight", false),
        (false, 0x38) => ("AltLeft", true),
        (true, 0x38) => ("AltRight", false),
        (false, 0x39) => ("Space", false),
        (true, 0x5B) => ("MetaLeft", true),
        (true, 0x5C) => ("MetaRight", false),
        (false, 0x3B) => ("F1", true),
        (false, 0x3C) => ("F2", true),
        (false, 0x3D) => ("F3", true),
        (false, 0x3E) => ("F4", true),
        (false, 0x3F) => ("F5", true),
        (false, 0x40) => ("F6", false),
        (false, 0x41) => ("F7", false),
        (false, 0x42) => ("F8", false),
        (false, 0x43) => ("F9", false),
        (false, 0x44) => ("F10", false),
        (false, 0x57) => ("F11", false),
        (false, 0x58) => ("F12", false),
        (true, 0x48) => ("ArrowUp", false),
        (true, 0x50) => ("ArrowDown", false),
        (true, 0x4B) => ("ArrowLeft", false),
        (true, 0x4D) => ("ArrowRight", false),
        (true, 0x47) => ("Home", false),
        (true, 0x4F) => ("End", false),
        (true, 0x49) => ("PageUp", false),
        (true, 0x51) => ("PageDown", false),
        (true, 0x52) => ("Insert", false),
        (true, 0x53) => ("Delete", false),
        (false, 0x01) => ("Escape", true),
        (false, 0x45) => ("NumLock", false),
        (false, 0x46) => ("ScrollLock", false),
        (true, 0x37) => ("PrintScreen", false),
        (false, 0x47) => ("Numpad7", false),
        (false, 0x48) => ("Numpad8", false),
        (false, 0x49) => ("Numpad9", false),
        (false, 0x4B) => ("Numpad4", false),
        (false, 0x4C) => ("Numpad5", false),
        (false, 0x4D) => ("Numpad6", false),
        (false, 0x4F) => ("Numpad1", false),
        (false, 0x50) => ("Numpad2", false),
        (false, 0x51) => ("Numpad3", false),
        (false, 0x52) => ("Numpad0", false),
        (false, 0x53) => ("NumpadDecimal", false),
        (false, 0x37) => ("NumpadMultiply", false),
        (false, 0x4A) => ("NumpadSubtract", false),
        (false, 0x4E) => ("NumpadAdd", false),
        (true, 0x5D) => ("ContextMenu", false),
        (true, 0x20) => ("AudioVolumeMute", false),
        (true, 0x2E) => ("AudioVolumeDown", false),
        (true, 0x30) => ("AudioVolumeUp", false),
        (true, 0x21) => ("LaunchApp2", false),
        _ => ("", false),
    };
    Some((code, left))
}

/// 同步桌宠窗口。返回真表示记住了新的自由位置，调用方应保存设置。
pub fn sync(prefs: &mut Prefs, anchor: Option<&Anchor>) -> bool {
    #[cfg(windows)]
    { host::sync(prefs, anchor) }
    #[cfg(not(windows))]
    { let _ = (prefs, anchor); false }
}

pub fn error() -> Option<String> {
    #[cfg(windows)]
    { host::error() }
    #[cfg(not(windows))]
    { None }
}

#[cfg(windows)]
#[path = "desk_pet_host.rs"]
mod host;

#[cfg(test)]
mod tests {
    use super::*;

    fn monitor() -> Px { Px { left: 0, top: 0, right: 1920, bottom: 1080 } }
    fn anchor(dock: Dock) -> Anchor {
        Anchor { origin: (800, 0), ppp: 1.0, dock, canvas: (640.0, 270.0), pill: (163.0, 30.0), edge_gap: 6.0, monitor: monitor(), island: 0, show: true }
    }

    #[test]
    fn default_size_sits_beside_a_thirty_pixel_pill() {
        assert_eq!(logical_size(false, 40), (264.0, 192.0));
        assert_eq!(logical_size(true, 40), (296.0, 208.0));
        assert_eq!(snap_percent(41), 40);
        assert_eq!(snap_percent(43), 45);
        assert_eq!(normalize_coat("nope"), "tuxedo");
    }

    #[test]
    fn top_dock_puts_the_cat_on_the_left_and_flips_at_the_screen_edge() {
        let mut prefs = Prefs::default();
        let (x, y, w, h, changed) = place(&mut prefs, &anchor(Dock::Top), Content::full(), monitor());
        let island = pill_px((800, 0), 1.0, Dock::Top, (640.0, 270.0), (163.0, 30.0), 6.0);
        assert!(!changed && !prefs.free);
        assert_eq!((w, h), (264, 192));
        assert_eq!(x + w + 8, island.left);
        assert_eq!(y, island.top);
        let mut edge = anchor(Dock::Top);
        edge.origin = (0, 0);
        let (x, _, w, _, _) = place(&mut Prefs::default(), &edge, Content::full(), monitor());
        let island = pill_px((0, 0), 1.0, Dock::Top, (640.0, 270.0), (163.0, 30.0), 6.0);
        assert!(x >= island.right, "左侧放不下时应改到岛的右侧，实际 {x}");
        assert_eq!(x, island.right + 8);
        assert!(x + w <= 1920);
    }

    #[test]
    fn free_placement_pins_once_then_stays_put() {
        let mut prefs = Prefs { free: true, ..Prefs::default() };
        let first = place(&mut prefs, &anchor(Dock::Top), Content::full(), monitor());
        assert!(first.4 && prefs.x == Some(first.0) && prefs.y == Some(first.1));
        let mut moved = anchor(Dock::Top);
        moved.origin = (1200, 0);
        let second = place(&mut prefs, &moved, Content::full(), monitor());
        assert!(!second.4);
        assert_eq!((second.0, second.1), (first.0, first.1));
    }

    #[test]
    fn prefs_round_trip_unknown_keys_and_blank_position() {
        let mut prefs = Prefs::default();
        assert!(!prefs.apply_kv("pet", "1"));
        assert!(prefs.apply_kv("desk_pet", "1") && prefs.enabled);
        assert!(prefs.apply_kv("desk_pet_layout", "104") && prefs.layout_104);
        assert!(prefs.apply_kv("desk_pet_layout", "108") && prefs.layout_104);
        assert!(prefs.apply_kv("desk_pet_character", "round"));
        assert!(prefs.apply_kv("desk_pet_engine", "2d"));
        assert!(prefs.apply_kv("desk_pet_x", "") && prefs.x.is_none());
        prefs.scale = 43;
        prefs.coat = "nope".into();
        let saved = prefs.kv();
        let mut loaded = Prefs::default();
        for (key, value) in saved { assert!(loaded.apply_kv(key, &value)); }
        loaded.normalize();
        assert!(loaded.enabled && loaded.layout_104);
        assert_eq!((loaded.character.as_str(), loaded.engine.as_str(), loaded.fur), ("round", "2d", true));
        assert_eq!(loaded.scale, 45);
        assert_eq!(loaded.coat, "tuxedo");
    }

    #[test]
    fn species_keeps_duck_coats_and_drops_dog() {
        assert_eq!(normalize_species("duck"), "duck");
        assert_eq!(normalize_species("dog"), "cat");
        assert_eq!(normalize_coat_for("duck", "khaki"), "khaki");
        assert_eq!(normalize_coat_for("duck", "tuxedo"), "yellow");
        assert_eq!(normalize_coat_for("cat", "yellow"), "tuxedo");
        let mut prefs = Prefs { species: "duck".into(), coat: "mint".into(), ..Prefs::default() };
        let saved = prefs.kv();
        let mut loaded = Prefs::default();
        for (key, value) in saved { assert!(loaded.apply_kv(key, &value)); }
        loaded.normalize();
        assert_eq!((loaded.species.as_str(), loaded.coat.as_str()), ("duck", "mint"));
        loaded.species = "dog".into();
        loaded.normalize();
        assert_eq!((loaded.species.as_str(), loaded.coat.as_str()), ("cat", "tuxedo"));
    }

    #[test]
    fn overlapping_head_still_drags_from_the_body_and_regions_parse() {
        let regions = [[0.39, 0.16, 0.22, 0.31], [0.37, 0.23, 0.26, 0.50], [0.33, 0.68, 0.43, 0.17]];
        assert!(can_drag(&regions, 0.45, 0.40), "头和身体重叠的胸口应能拖");
        assert!(can_drag(&regions, 0.40, 0.72), "键盘应能拖");
        assert!(!can_drag(&regions, 0.45, 0.18), "只有头的位置不拖");
        let parsed = parse_regions(r#"{"t":"hit","r":[[0.1,0.2,0.3,0.4]]}"#).expect("对象");
        assert_eq!(parsed, vec![[0.1, 0.2, 0.3, 0.4]]);
        let wrapped = parse_regions(r#""{\"t\":\"hit\",\"r\":[[0.1,0.2,0.3,0.4]]}""#).expect("字符串再包一层");
        assert_eq!(wrapped, parsed);
    }

    #[test]
    fn physical_keys_name_the_hand_without_recording_characters() {
        assert_eq!(key_name(0x1E, false), Some(("KeyA", true)));
        assert_eq!(key_name(0x19, false), Some(("KeyP", false)));
        assert_eq!(key_name(0x4B, true), Some(("ArrowLeft", false)));
        assert_eq!(key_name(0, false), None);
    }

    #[test]
    fn content_can_sit_on_the_screen_edge_while_the_margin_hangs_off() {
        let content = Content { x: 0.25, y: 0.2, w: 0.5, h: 0.6 };
        let mut prefs = Prefs { free: true, edge_peek: false, x: Some(1920 - 264), y: Some(0), ..Prefs::default() };
        let (x, y, w, h, changed) = place(&mut prefs, &anchor(Dock::Top), content, monitor());
        let right = x + ((content.x + content.w) * w as f64).round() as i32;
        let top = y + (content.y * h as f64).round() as i32;
        assert!(changed);
        assert_eq!(right, 1920, "键盘右侧应贴住屏幕");
        assert_eq!(top, 0, "猫的上沿应贴住屏幕");
        assert!(x + w > 1920, "透明边可以探出屏幕");
        let island = pill_px((800, 0), 1.0, Dock::Top, (640.0, 270.0), (163.0, 30.0), 6.0);
        let (docked, _, width, _, _) = place(&mut Prefs::default(), &anchor(Dock::Top), content, monitor());
        let edge = docked + ((content.x + content.w) * width as f64).round() as i32;
        assert_eq!(edge + 8, island.left, "贴岛的缝算到内容边缘");
    }

    #[test]
    fn peek_keeps_a_sliver_and_a_password_hides_the_key_name() {
        assert_eq!(snap_opacity(10), 20);
        assert_eq!(snap_opacity(23), 25);
        let tucked = peek_window(-400, 0, (264, 192), Content::full(), monitor(), 36);
        assert_eq!(tucked.0 + 264, 36, "探出后屏幕里应只留 36 像素");
        assert_eq!(veiled_key("KeyA", true), "");
        assert_eq!(veiled_key("KeyA", false), "KeyA");
    }

    #[test]
    fn peek_detects_a_deep_side_push_and_snaps_the_window_flush() {
        let screen = Px { left: 0, top: 0, right: 1920, bottom: 1080 };
        let win_w = 400;
        assert_eq!(detect_peek_edge(200, 500, -100, win_w, screen), "left");
        assert_eq!(detect_peek_edge(1700, 500, 1620, win_w, screen), "right");
        assert_eq!(detect_peek_edge(40, 40, -20, win_w, screen), "none", "角上不算");
        assert_eq!(detect_peek_edge(960, 20, 700, win_w, screen), "none", "上边不算");
        assert_eq!(detect_peek_edge(8, 500, -40, win_w, screen), "left", "光标贴边并且窗口探出 8%");
        assert_eq!(snap_peek_window("left", 300, win_w, 280, screen), Some((0, 300)));
        assert_eq!(snap_peek_window("right", 900, win_w, 280, screen), Some((1520, 800)));
        assert_eq!(snap_peek_window("none", 300, win_w, 280, screen), None);
    }

    #[test]
    fn frame_message_rejects_a_box_that_would_let_the_window_fly_off() {
        let parsed = parse_frame(r#"{"t":"frame","r":[0.2,0.1,0.55,0.7]}"#).expect("内容范围");
        assert_eq!(parsed, Content { x: 0.2, y: 0.1, w: 0.55, h: 0.7 });
        assert!(parse_frame(r#"{"t":"frame","r":[0.0,0.0,0.05,0.9]}"#).is_none());
    }
}
