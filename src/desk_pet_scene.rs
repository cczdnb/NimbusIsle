//! 桌宠让路、省电和会话演出的判定。这里只看名字和矩形，不碰窗口。

/// 完成和报错在猫身上只留一会儿。岛上的保留时间最短也有一分钟。
pub const ERROR_HOLD_MS: u64 = 8_500;
pub const DONE_HOLD_MS: u64 = 6_500;
/// 同一次正在跑只记一只钟。步骤名变了不重计，离开这次再跑才重新开始。
pub const TYPE_HOLD_MS: u64 = 12_000;
pub const TAIL_HOLD_MS: u64 = 6_000;
pub const SESSION_KEEP_FLOOR_MS: u64 = 60_000;
pub const HINT_HOLD_MS: u64 = 8_000;
/// 前台大约每 2 秒看一次。游戏离开后再等 4 次，CAD 等 2 次。
pub const GAME_CLEAR_TICKS: u8 = 4;
pub const CAD_CLEAR_TICKS: u8 = 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SceneKind {
    Quiet,
    Game,
    Cad,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AdminCue {
    None,
    Elevate,
    Pause,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Cover<'a> {
    pub exe: &'a str,
    pub class_name: &'a str,
    pub topmost: bool,
    pub fullscreen: bool,
    pub overlaps: bool,
    pub visible: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Performance {
    Idle,
    Type { source: String, text: String },
    Tail { source: String, text: String },
    Wait { source: String, text: String },
    Error { source: String, text: String },
    Done { source: String, text: String },
}

impl Performance {
    pub fn kind(&self) -> &'static str {
        match self {
            Self::Idle => "",
            Self::Type { .. } => "type",
            Self::Tail { .. } => "tail",
            Self::Wait { .. } => "wait",
            Self::Error { .. } => "error",
            Self::Done { .. } => "done",
        }
    }

    pub fn text(&self) -> &str {
        match self {
            Self::Idle => "",
            Self::Type { text, .. } | Self::Tail { text, .. } | Self::Wait { text, .. } | Self::Error { text, .. } | Self::Done { text, .. } => text,
        }
    }

    pub fn mood(&self) -> &'static str {
        match self {
            Self::Idle | Self::Type { .. } | Self::Tail { .. } => "",
            Self::Wait { .. } => "ask",
            Self::Error { .. } => "error",
            Self::Done { .. } => "done",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PerformanceLatch {
    key: String,
    started_ms: u64,
}

impl Default for PerformanceLatch {
    fn default() -> Self {
        Self { key: String::new(), started_ms: 0 }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EcoLatch {
    pub game: bool,
    pub cad: bool,
    game_miss: u8,
    cad_miss: u8,
}

impl Default for EcoLatch {
    fn default() -> Self {
        Self { game: false, cad: false, game_miss: 0, cad_miss: 0 }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AdminHintLatch {
    exe: String,
    cue: AdminCue,
    until_ms: u64,
}

impl Default for AdminHintLatch {
    fn default() -> Self {
        Self { exe: String::new(), cue: AdminCue::None, until_ms: 0 }
    }
}

pub fn is_true_fullscreen(win: (i32, i32, i32, i32), monitor: (i32, i32, i32, i32), work: (i32, i32, i32, i32), maximized_with_caption: bool) -> bool {
    let (left, top, right, bottom) = win;
    let (ml, mt, mr, mb) = monitor;
    let (wl, wt, wr, wb) = work;
    let width = mr - ml;
    let height = mb - mt;
    if width <= 0 || height <= 0 {
        return false;
    }
    let covers = left <= ml + 2 && top <= mt + 2 && right >= mr - 2 && bottom >= mb - 2;
    if !covers {
        return false;
    }
    let taskbar = (wl - ml) > 4 || (wt - mt) > 4 || (mr - wr) > 4 || (mb - wb) > 4;
    if taskbar {
        return true;
    }
    !maximized_with_caption
}

pub fn rects_overlap(a: (i32, i32, i32, i32), b: (i32, i32, i32, i32)) -> bool {
    a.0 < b.2 && b.0 < a.2 && a.1 < b.3 && b.1 < a.3
}

pub fn yields_to(cover: &Cover<'_>) -> bool {
    if !cover.visible || !cover.overlaps || is_ime_class(cover.class_name) {
        return false;
    }
    if cover.topmost && is_screenshot_exe(cover.exe) {
        return true;
    }
    if cover.topmost && cover.fullscreen && is_chat_exe(cover.exe) {
        return true;
    }
    if cover.fullscreen && is_remote_desktop(cover.class_name, cover.exe) {
        return true;
    }
    cover.topmost && is_flyout_class(cover.class_name)
}

pub fn classify_foreground(exe_path: &str, title: &str) -> SceneKind {
    let path = exe_path.trim().replace('/', "\\").to_ascii_lowercase();
    let exe = path.rsplit('\\').next().unwrap_or("");
    if exe.is_empty() {
        return SceneKind::Quiet;
    }
    if is_cad_exe(exe) {
        return SceneKind::Cad;
    }
    if is_quiet_exe(exe) {
        return SceneKind::Quiet;
    }
    if KNOWN_GAMES.iter().any(|name| exe == *name) {
        return SceneKind::Game;
    }
    let title = title.to_ascii_lowercase();
    if (exe == "java.exe" || exe == "javaw.exe") && (title.contains("minecraft") || title.contains("我的世界")) {
        return SceneKind::Game;
    }
    if exe.ends_with("-win64-shipping.exe") || exe.ends_with("-wingdk-shipping.exe") || exe.ends_with("_shipping.exe") {
        return SceneKind::Game;
    }
    if LIBRARY_MARKERS.iter().any(|marker| path.contains(marker)) && !HELPER_WORDS.iter().any(|word| exe.contains(word)) {
        return SceneKind::Game;
    }
    SceneKind::Quiet
}

pub fn admin_cue(kind: SceneKind, exe_name: &str, target_elevated: bool, self_elevated: bool) -> AdminCue {
    if kind != SceneKind::Game || !target_elevated || self_elevated {
        return AdminCue::None;
    }
    let exe = exe_name.trim().replace('/', "\\").to_ascii_lowercase();
    let exe = exe.rsplit('\\').next().unwrap_or(&exe);
    if KERNEL_GAMES.iter().any(|name| exe == *name) {
        AdminCue::Pause
    } else {
        AdminCue::Elevate
    }
}

pub fn admin_hint_text(cue: AdminCue) -> &'static str {
    match cue {
        AdminCue::None => "",
        AdminCue::Elevate => "要看到按键，请用管理员身份重新打开",
        AdminCue::Pause => "这款游戏请先暂停桌宠",
    }
}

pub fn step_admin_hint(latch: &mut AdminHintLatch, now_ms: u64, exe: &str, cue: AdminCue) -> &'static str {
    if cue == AdminCue::None {
        return "";
    }
    let exe = exe.trim().to_ascii_lowercase();
    if latch.exe != exe || latch.cue != cue {
        latch.exe = exe;
        latch.cue = cue;
        latch.until_ms = now_ms.saturating_add(HINT_HOLD_MS);
    }
    if now_ms < latch.until_ms { admin_hint_text(cue) } else { "" }
}

pub fn step_eco(latch: &mut EcoLatch, seen: SceneKind) -> (bool, bool) {
    match seen {
        SceneKind::Game => {
            latch.game = true;
            latch.game_miss = 0;
            miss_cad(latch);
        }
        SceneKind::Cad => {
            latch.cad = true;
            latch.cad_miss = 0;
            miss_game(latch);
        }
        SceneKind::Quiet => {
            miss_game(latch);
            miss_cad(latch);
        }
    }
    (latch.game, latch.game || latch.cad)
}

pub fn reset_eco(latch: &mut EcoLatch) {
    *latch = EcoLatch::default();
}

pub fn present(latch: &mut PerformanceLatch, now_ms: u64, id: &str, source: &str, phase: &str, step: &str) -> Performance {
    let source = source.trim();
    let phase = match phase {
        "run" | "ask" | "error" | "done" => phase,
        _ => "",
    };
    if phase.is_empty() {
        latch.key.clear();
        return Performance::Idle;
    }
    // 钟认这一行。步骤名空了又出现、或者从 edit_file 换成别的，都不重计。
    // 离开 run 再回来，或者换成另一行，才是下一次。用户敲键只在页面上让开，不动这只钟。
    let episode = {
        let id = id.trim();
        if id.is_empty() { source.to_string() } else { id.to_string() }
    };
    let key = format!("{episode}|{phase}");
    if latch.key != key {
        latch.key = key;
        latch.started_ms = now_ms;
    }
    let hold = match phase {
        "error" => ERROR_HOLD_MS,
        "done" => DONE_HOLD_MS,
        "run" if command_step(step) => TAIL_HOLD_MS,
        "run" => TYPE_HOLD_MS,
        _ => u64::MAX,
    };
    if now_ms.saturating_sub(latch.started_ms) >= hold {
        return Performance::Idle;
    }
    let text = |body: &str| if source.is_empty() { body.to_string() } else { format!("{source} · {body}") };
    match phase {
        "run" if command_step(step) => Performance::Tail { source: source.to_string(), text: text("运行命令中…") },
        "run" => Performance::Type { source: source.to_string(), text: text("写代码中…") },
        "ask" => Performance::Wait { source: source.to_string(), text: text("等你确认") },
        "error" => Performance::Error { source: source.to_string(), text: text("出错了") },
        "done" => Performance::Done { source: source.to_string(), text: text("做好了") },
        _ => Performance::Idle,
    }
}

fn miss_game(latch: &mut EcoLatch) {
    if !latch.game {
        return;
    }
    latch.game_miss = latch.game_miss.saturating_add(1);
    if latch.game_miss >= GAME_CLEAR_TICKS {
        latch.game = false;
        latch.game_miss = 0;
    }
}

fn miss_cad(latch: &mut EcoLatch) {
    if !latch.cad {
        return;
    }
    latch.cad_miss = latch.cad_miss.saturating_add(1);
    if latch.cad_miss >= CAD_CLEAR_TICKS {
        latch.cad = false;
        latch.cad_miss = 0;
    }
}

fn command_step(step: &str) -> bool {
    step.split(|ch: char| !ch.is_ascii_alphanumeric()).any(|word| {
        matches!(word.to_ascii_lowercase().as_str(), "command" | "bash" | "shell" | "exec" | "terminal" | "powershell" | "cmd")
    })
}

fn is_screenshot_exe(exe: &str) -> bool {
    matches!(
        exe_name(exe).as_str(),
        "snipaste.exe" | "pixpin.exe" | "screenclippinghost.exe" | "snippingtool.exe" | "sharex.exe" | "fscapture.exe" | "flameshot.exe" | "greenshot.exe" | "lightshot.exe" | "picpick.exe"
    )
}

fn is_chat_exe(exe: &str) -> bool {
    matches!(
        exe_name(exe).as_str(),
        "wechat.exe" | "weixin.exe" | "wechatappex.exe" | "qq.exe" | "tim.exe" | "dingtalk.exe" | "feishu.exe" | "lark.exe" | "wxwork.exe"
    )
}

fn is_remote_desktop(class_name: &str, exe: &str) -> bool {
    if class_name.eq_ignore_ascii_case("TscShellContainerClass") {
        return true;
    }
    matches!(
        exe_name(exe).as_str(),
        "mstsc.exe" | "msrdc.exe" | "windowsapp.exe" | "rdclient.exe" | "wfica32.exe" | "rustdesk.exe" | "todesk.exe" | "sunloginclient.exe" | "parsec.exe" | "vmware-view.exe" | "vmplayer.exe" | "vmware.exe" | "virtualboxvm.exe"
    )
}

fn is_flyout_class(class_name: &str) -> bool {
    matches!(
        class_name,
        "Windows.UI.Core.CoreWindow" | "XamlExplorerHostIslandWindow" | "ControlCenterWindow" | "TopLevelWindowForOverflowXamlIsland" | "NotifyIconOverflowWindow" | "MultitaskingViewFrame"
    )
}

fn is_ime_class(class_name: &str) -> bool {
    let lower = class_name.to_ascii_lowercase();
    lower == "ime"
        || lower == "default ime"
        || lower == "msctfime ui"
        || lower.starts_with("sopy_")
        || lower.contains("sogou")
        || lower.contains("baiduime")
        || lower.contains("wetype")
        || lower.contains("qqpinyin")
        || lower.contains("iflyime")
        || lower.contains("candidate")
}

fn is_quiet_exe(exe: &str) -> bool {
    matches!(
        exe,
        "yunyu.exe"
            | "explorer.exe"
            | "chrome.exe"
            | "msedge.exe"
            | "firefox.exe"
            | "brave.exe"
            | "opera.exe"
            | "vivaldi.exe"
            | "winword.exe"
            | "excel.exe"
            | "powerpnt.exe"
            | "wps.exe"
            | "code.exe"
            | "cursor.exe"
            | "devenv.exe"
            | "wechat.exe"
            | "weixin.exe"
            | "qq.exe"
            | "tim.exe"
            | "dingtalk.exe"
            | "feishu.exe"
            | "lark.exe"
            | "wxwork.exe"
            | "discord.exe"
            | "slack.exe"
            | "spotify.exe"
            | "cloudmusic.exe"
            | "qqmusic.exe"
            | "vlc.exe"
            | "potplayermini64.exe"
            | "steam.exe"
            | "steamwebhelper.exe"
            | "epicgameslauncher.exe"
            | "wegame.exe"
            | "obs64.exe"
            | "obs32.exe"
            | "mstsc.exe"
    )
}

fn is_cad_exe(exe: &str) -> bool {
    let stem = exe.trim_end_matches(".exe");
    for prefix in ["gstarcad", "bricscad", "zwcad", "revit", "acad", "gcad"] {
        if let Some(rest) = stem.strip_prefix(prefix) {
            if cad_suffix(rest) {
                return true;
            }
        }
    }
    false
}

fn cad_suffix(rest: &str) -> bool {
    let rest = rest.strip_prefix("lt").or_else(|| rest.strip_prefix("pro")).unwrap_or(rest);
    rest.is_empty() || rest.chars().all(|ch| ch.is_ascii_digit())
}

fn exe_name(exe: &str) -> String {
    exe.trim().replace('/', "\\").rsplit('\\').next().unwrap_or("").to_ascii_lowercase()
}

const KNOWN_GAMES: &[&str] = &[
    "cs2.exe",
    "csgo.exe",
    "dota2.exe",
    "r5apex.exe",
    "r5apex_dx12.exe",
    "tslgame.exe",
    "overwatch.exe",
    "valorant-win64-shipping.exe",
    "league of legends.exe",
    "deltaforceclient-win64-shipping.exe",
    "df_client.exe",
    "narakabladepoint.exe",
    "genshinimpact.exe",
    "yuanshen.exe",
    "starrail.exe",
];

const KERNEL_GAMES: &[&str] = &[
    "valorant-win64-shipping.exe",
    "deltaforceclient-win64-shipping.exe",
    "df_client.exe",
    "league of legends.exe",
];

const LIBRARY_MARKERS: &[&str] = &["\\steamapps\\", "\\epic games\\", "\\wegameapps\\"];

const HELPER_WORDS: &[&str] = &["launcher", "crashhandler", "overlay", "webhelper", "helper", "setup", "uninstall", "easyanticheat", "battleye"];

#[cfg(test)]
mod tests {
    use super::*;

    fn cover<'a>(exe: &'a str, class_name: &'a str, topmost: bool, fullscreen: bool) -> Cover<'a> {
        Cover { exe, class_name, topmost, fullscreen, overlaps: true, visible: true }
    }

    #[test]
    fn fullscreen_covers_the_monitor_and_skips_a_maximized_window_when_the_taskbar_is_hidden() {
        let monitor = (0, 0, 1920, 1080);
        let work = (0, 0, 1920, 1040);
        assert!(is_true_fullscreen(monitor, monitor, work, true));
        assert!(!is_true_fullscreen((0, 0, 1920, 1040), monitor, work, true));
        let hidden_bar = monitor;
        assert!(!is_true_fullscreen(monitor, monitor, hidden_bar, true));
        assert!(is_true_fullscreen(monitor, monitor, hidden_bar, false));
    }

    #[test]
    fn screenshot_chat_remote_and_flyout_yield_while_ime_does_not() {
        assert!(yields_to(&cover("Snipaste.exe", "SnipasteWnd", true, false)));
        assert!(!yields_to(&cover("PixPin.exe", "PixPin", false, true)));
        assert!(yields_to(&cover("WeChat.exe", "WeChatMainWndForPC", true, true)));
        assert!(!yields_to(&cover("QQ.exe", "TXGuiFoundation", true, false)));
        assert!(yields_to(&cover("mstsc.exe", "TscShellContainerClass", false, true)));
        assert!(yields_to(&cover("RustDesk.exe", "FLUTTER_RUNNER_WIN32_WINDOW", false, true)));
        assert!(!yields_to(&cover("ToDesk.exe", "ToDesk", false, false)));
        assert!(!yields_to(&cover("App.exe", "Windows.UI.Core.CoreWindow", false, false)), "普通窗口即使是这个类也不让路");
        assert!(yields_to(&cover("ShellExperienceHost.exe", "Windows.UI.Core.CoreWindow", true, false)));
        assert!(!yields_to(&cover("Sogou.exe", "Sogou_Candidate", true, false)));
        let mut missed = cover("Snipaste.exe", "SnipasteWnd", true, true);
        missed.overlaps = false;
        assert!(!yields_to(&missed));
    }

    #[test]
    fn games_cad_and_ordinary_apps_stay_in_their_own_buckets() {
        assert_eq!(classify_foreground(r"D:\Steam\steamapps\common\Game\Game.exe", ""), SceneKind::Game);
        assert_eq!(classify_foreground(r"D:\Steam\steamapps\common\Game\overlay.exe", ""), SceneKind::Quiet);
        assert_eq!(classify_foreground(r"C:\Games\Demo-Win64-Shipping.exe", ""), SceneKind::Game);
        assert_eq!(classify_foreground(r"C:\Java\javaw.exe", "Minecraft 1.20"), SceneKind::Game);
        assert_eq!(classify_foreground(r"C:\Java\javaw.exe", "IntelliJ"), SceneKind::Quiet);
        assert_eq!(classify_foreground(r"C:\Program Files\cursor.exe", ""), SceneKind::Quiet);
        assert_eq!(classify_foreground(r"C:\CAD\acad2024.exe", ""), SceneKind::Cad);
        assert_eq!(classify_foreground(r"C:\CAD\acadlt.exe", ""), SceneKind::Cad);
        assert_eq!(classify_foreground(r"C:\Apps\academy.exe", ""), SceneKind::Quiet);
        assert_eq!(classify_foreground(r"C:\Windows\explorer.exe", ""), SceneKind::Quiet);
    }

    #[test]
    fn eco_waits_before_dropping_a_game_or_cad_and_pause_clears_both() {
        let mut latch = EcoLatch::default();
        assert_eq!(step_eco(&mut latch, SceneKind::Game), (true, true));
        step_eco(&mut latch, SceneKind::Quiet);
        assert!(latch.game, "离开一次仍算在游戏里");
        for _ in 0..3 {
            step_eco(&mut latch, SceneKind::Quiet);
        }
        assert!(!latch.game);
        assert_eq!(step_eco(&mut latch, SceneKind::Cad), (false, true));
        step_eco(&mut latch, SceneKind::Quiet);
        assert!(latch.cad);
        step_eco(&mut latch, SceneKind::Quiet);
        assert!(!latch.cad);
        step_eco(&mut latch, SceneKind::Game);
        reset_eco(&mut latch);
        assert_eq!((latch.game, latch.cad), (false, false));
    }

    #[test]
    fn admin_hint_skips_kernel_games_and_shows_once_per_executable() {
        assert_eq!(admin_cue(SceneKind::Game, "cs2.exe", true, false), AdminCue::Elevate);
        assert_eq!(admin_cue(SceneKind::Game, "VALORANT-Win64-Shipping.exe", true, false), AdminCue::Pause);
        assert_eq!(admin_cue(SceneKind::Game, "cs2.exe", true, true), AdminCue::None);
        assert_eq!(admin_cue(SceneKind::Cad, "acad.exe", true, false), AdminCue::None);
        let mut latch = AdminHintLatch::default();
        assert_eq!(step_admin_hint(&mut latch, 0, "cs2.exe", AdminCue::Elevate), "要看到按键，请用管理员身份重新打开");
        assert_eq!(step_admin_hint(&mut latch, HINT_HOLD_MS, "cs2.exe", AdminCue::Elevate), "");
        assert_eq!(step_admin_hint(&mut latch, HINT_HOLD_MS + 1000, "cs2.exe", AdminCue::Elevate), "");
        assert_eq!(step_admin_hint(&mut latch, HINT_HOLD_MS + 1000, "valorant-win64-shipping.exe", AdminCue::Pause), "这款游戏请先暂停桌宠");
    }

    #[test]
    fn a_command_step_uses_the_tail_and_finished_acts_end_before_the_island_keeps_them() {
        assert!(DONE_HOLD_MS < SESSION_KEEP_FLOOR_MS);
        assert!(ERROR_HOLD_MS < SESSION_KEEP_FLOOR_MS);
        let mut latch = PerformanceLatch::default();
        let typing = present(&mut latch, 0, "row-a", "Cursor", "run", "edit_file");
        assert_eq!(typing.kind(), "type");
        assert_eq!(typing.text(), "Cursor · 写代码中…");
        let tail = present(&mut latch, 10, "row-b", "Codex", "run", "Bash");
        assert_eq!(tail.kind(), "tail");
        assert_eq!(tail.text(), "Codex · 运行命令中…");
        assert_ne!(typing.kind(), "tail");
        let done = present(&mut latch, 20, "row-c", "Claude", "done", "");
        assert_eq!(done.kind(), "done");
        assert_eq!(done.mood(), "done");
        let still = present(&mut latch, 20 + DONE_HOLD_MS - 1, "row-c", "Claude", "done", "");
        assert_eq!(still.kind(), "done");
        let over = present(&mut latch, 20 + DONE_HOLD_MS, "row-c", "Claude", "done", "");
        assert_eq!(over, Performance::Idle);
        let error = present(&mut latch, 100, "row-d", "Cursor", "error", "");
        assert_eq!(error.mood(), "error");
        assert_eq!(present(&mut latch, 100 + ERROR_HOLD_MS, "row-d", "Cursor", "error", ""), Performance::Idle);
        let mut typing_latch = PerformanceLatch::default();
        assert_eq!(present(&mut typing_latch, 0, "row-e", "Cursor", "run", "").kind(), "type");
        assert_eq!(present(&mut typing_latch, 4_000, "row-e", "Cursor", "run", "edit_file").kind(), "type", "步骤名空了又出现不重计");
        assert_eq!(present(&mut typing_latch, 5_000, "row-e", "Cursor", "run", "Bash").kind(), "tail", "同一次里换到命令，钟从这次开始算");
        assert_eq!(present(&mut typing_latch, TAIL_HOLD_MS, "row-e", "Cursor", "run", "Bash"), Performance::Idle, "甩尾到点就停");
        assert_eq!(present(&mut typing_latch, TAIL_HOLD_MS, "row-e", "Cursor", "run", "edit_file").kind(), "type", "回到写代码仍用原来的 12 秒");
        assert_eq!(present(&mut typing_latch, TYPE_HOLD_MS, "row-e", "Cursor", "run", "other_file"), Performance::Idle, "同一次正在跑到点就停");
        assert_eq!(present(&mut typing_latch, TYPE_HOLD_MS + 1_000, "row-e", "Cursor", "ask", "").kind(), "wait");
        assert_eq!(present(&mut typing_latch, TYPE_HOLD_MS + 2_000, "row-e", "Cursor", "run", "edit_file").kind(), "type", "离开后再跑是下一次");
        assert_eq!(present(&mut typing_latch, TYPE_HOLD_MS, "row-f", "Cursor", "run", "executable").kind(), "type", "executable 不是跑命令");
        assert_eq!(present(&mut latch, 0, "row-g", "Cursor", "ask", "").kind(), "wait");
        assert_eq!(present(&mut latch, 0, "", "", "", "").kind(), "");
    }
}
