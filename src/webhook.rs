//! 本机通知接口。只监听回环地址，供本机其它程序把一条通知推到岛上。
//!
//! `POST http://127.0.0.1:17321/notify`
//! `Content-Type: application/json`
//! `{"title":"构建完成","body":"yunyu 已编译"}`
//!
//! `duration` 可选，单位秒，缺省 8，限制在 2 到 30。

use std::io::{ErrorKind, Read, Write};
use std::net::{IpAddr, Shutdown, SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender, TrySendError};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

pub const ADDR: &str = "127.0.0.1:17321";
const V6_ADDR: &str = "[::1]:17321";
const MAX_HEADER: usize = 8 * 1024;
const MAX_BODY: usize = 8 * 1024;
const MAX_TITLE: usize = 80;
const MAX_TEXT: usize = 240;
const QUEUE: usize = 32;

#[derive(Clone, Debug, PartialEq)]
pub struct Notice {
    pub title: String,
    pub body: String,
    pub duration: f64,
}

pub struct Service {
    rx: Receiver<Notice>,
    stop: Arc<AtomicBool>,
    error: Option<String>,
}

impl Service {
    pub fn start(wake: impl Fn() + Send + Sync + 'static) -> Self {
        let (tx, rx) = mpsc::sync_channel(QUEUE);
        let stop = Arc::new(AtomicBool::new(false));
        let wake: Arc<dyn Fn() + Send + Sync> = Arc::new(wake);
        let error = match listen(ADDR, tx.clone(), Arc::clone(&wake), Arc::clone(&stop)) {
            Ok(()) => {
                let _ = listen(V6_ADDR, tx, wake, Arc::clone(&stop));
                None
            }
            Err(error) => Some(format!("本机通知接口没能打开：{ADDR}（{error}）")),
        };
        Self { rx, stop, error }
    }

    pub fn error(&self) -> Option<&str> {
        self.error.as_deref()
    }

    pub fn try_recv(&self) -> Option<Notice> {
        self.rx.try_recv().ok()
    }
}

impl Drop for Service {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

fn listen(addr: &str, tx: SyncSender<Notice>, wake: Arc<dyn Fn() + Send + Sync>, stop: Arc<AtomicBool>) -> std::io::Result<()> {
    let listener = TcpListener::bind(addr)?;
    listener.set_nonblocking(true)?;
    thread::Builder::new()
        .name("yunyu-webhook".into())
        .spawn(move || serve(listener, tx, wake, stop))
        .map_err(std::io::Error::other)?;
    Ok(())
}

fn serve(listener: TcpListener, tx: SyncSender<Notice>, wake: Arc<dyn Fn() + Send + Sync>, stop: Arc<AtomicBool>) {
    while !stop.load(Ordering::Relaxed) {
        match listener.accept() {
            Ok((stream, peer)) => {
                if local_peer(peer) {
                    let _ = stream.set_nonblocking(false);
                    handle(stream, &tx, wake.as_ref());
                }
            }
            Err(error) if error.kind() == ErrorKind::WouldBlock => thread::sleep(Duration::from_millis(20)),
            Err(_) => break,
        }
    }
}

fn local_peer(peer: SocketAddr) -> bool {
    match peer.ip() {
        IpAddr::V4(ip) => ip.is_loopback(),
        IpAddr::V6(ip) => ip.is_loopback() || ip.to_ipv4_mapped().is_some_and(|ip| ip.is_loopback()),
    }
}

enum ReadState {
    Partial,
    Done(Outcome),
}

struct Outcome {
    status: u16,
    body: String,
    notice: Option<Notice>,
}

fn handle(mut stream: TcpStream, tx: &SyncSender<Notice>, wake: &dyn Fn()) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(3)));
    let mut buf = Vec::new();
    let mut tmp = [0u8; 1024];
    let deadline = Instant::now() + Duration::from_secs(3);
    let outcome = loop {
        match interpret(&buf) {
            ReadState::Done(outcome) => break outcome,
            ReadState::Partial if Instant::now() >= deadline => break fail(408, "请求超时"),
            ReadState::Partial => match stream.read(&mut tmp) {
                Ok(0) => break fail(400, "请求不完整"),
                Ok(n) => {
                    buf.extend_from_slice(&tmp[..n]);
                    if buf.len() > MAX_HEADER + MAX_BODY {
                        break fail(413, "内容过大");
                    }
                }
                Err(error) if error.kind() == ErrorKind::TimedOut || error.kind() == ErrorKind::WouldBlock => break fail(408, "请求超时"),
                Err(_) => return,
            },
        }
    };
    let Outcome { status, body, notice } = outcome;
    let (status, body) = if let Some(notice) = notice {
        match tx.try_send(notice) {
            Ok(()) => {
                wake();
                (status, body)
            }
            Err(TrySendError::Full(_)) | Err(TrySendError::Disconnected(_)) => (503, fail(503, "岛上通知太多，请稍后再试").body),
        }
    } else {
        (status, body)
    };
    write_json(&mut stream, status, &body);
}

fn write_json(stream: &mut TcpStream, status: u16, body: &str) {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        404 => "Not Found",
        405 => "Method Not Allowed",
        408 => "Request Timeout",
        413 => "Payload Too Large",
        503 => "Service Unavailable",
        _ => "Error",
    };
    let payload = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(payload.as_bytes());
    let _ = stream.flush();
    let _ = stream.shutdown(Shutdown::Write);
}

fn interpret(buf: &[u8]) -> ReadState {
    let Some(end) = header_end(buf) else {
        return if buf.len() > MAX_HEADER { ReadState::Done(fail(413, "内容过大")) } else { ReadState::Partial };
    };
    let Ok(head) = std::str::from_utf8(&buf[..end]) else {
        return ReadState::Done(fail(400, "请求头无法解析"));
    };
    let mut lines = head.split('\n').map(|line| line.trim_end_matches('\r'));
    let Some(request) = lines.next() else { return ReadState::Done(fail(400, "请求不完整")); };
    let mut parts = request.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("/");
    let mut length = None;
    let mut length_invalid = false;
    let mut chunked = false;
    for line in lines {
        if line.is_empty() { continue; }
        let Some((name, value)) = line.split_once(':') else { continue };
        let value = value.trim();
        if name.eq_ignore_ascii_case("content-length") {
            match value.parse::<usize>() {
                Ok(n) if length.is_none() || length == Some(n) => length = Some(n),
                _ => length_invalid = true,
            }
        } else if name.eq_ignore_ascii_case("transfer-encoding") && value.eq_ignore_ascii_case("chunked") {
            chunked = true;
        }
    }
    if length_invalid {
        return ReadState::Done(fail(400, "Content-Length 无效"));
    }
    if chunked && length.is_none() {
        return ReadState::Done(fail(400, "请带上 Content-Length"));
    }
    let length = length.unwrap_or(0);
    if length > MAX_BODY {
        return ReadState::Done(fail(413, "内容过大"));
    }
    if buf.len() < end + length {
        return ReadState::Partial;
    }
    let path = target.split('?').next().unwrap_or(target).trim_end_matches('/');
    if path != "/notify" {
        return ReadState::Done(fail(404, "未知路径"));
    }
    if !method.eq_ignore_ascii_case("POST") {
        return ReadState::Done(fail(405, "请用 POST"));
    }
    let body = &buf[end..end + length];
    let body = body.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(body);
    ReadState::Done(match std::str::from_utf8(body).ok().and_then(|text| parse_notice(text).transpose()) {
        Some(Ok(notice)) => Outcome { status: 200, body: r#"{"ok":true}"#.into(), notice: Some(notice) },
        Some(Err(message)) => fail(400, message),
        None => fail(400, "JSON 无法解析"),
    })
}

/// `Ok(None)` 表示正文不是 JSON 对象；`Err` 是字段不对。
fn parse_notice(text: &str) -> Result<Option<Notice>, &'static str> {
    let text = text.trim();
    if text.is_empty() {
        return Err("需要 title");
    }
    let value: serde_json::Value = match serde_json::from_str(text) {
        Ok(value) => value,
        Err(_) => return Ok(None),
    };
    let Some(value) = value.as_object() else { return Err("需要 JSON 对象"); };
    let title = match value.get("title") {
        Some(serde_json::Value::String(title)) => clean(title, MAX_TITLE),
        _ => return Err("需要 title"),
    };
    if title.is_empty() {
        return Err("需要 title");
    }
    let body = match value.get("body") {
        None | Some(serde_json::Value::Null) => String::new(),
        Some(serde_json::Value::String(body)) => clean(body, MAX_TEXT),
        Some(_) => return Err("body 需要是文字"),
    };
    let duration = match value.get("duration") {
        None | Some(serde_json::Value::Null) => 8.0,
        Some(serde_json::Value::Number(n)) => n.as_f64().unwrap_or(8.0).clamp(2.0, 30.0),
        Some(_) => return Err("duration 需要是秒数"),
    };
    Ok(Some(Notice { title, body, duration }))
}

fn clean(text: &str, max: usize) -> String {
    text.chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max)
        .collect()
}

fn fail(status: u16, message: &str) -> Outcome {
    Outcome { status, body: format!(r#"{{"ok":false,"error":"{message}"}}"#), notice: None }
}

fn header_end(buf: &[u8]) -> Option<usize> {
    let crlf = buf.windows(4).position(|w| w == b"\r\n\r\n").map(|i| i + 4);
    let lf = buf.windows(2).position(|w| w == b"\n\n").map(|i| i + 2);
    match (crlf, lf) {
        (Some(crlf), Some(lf)) => Some(crlf.min(lf)),
        (Some(end), None) | (None, Some(end)) => Some(end),
        (None, None) => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(method: &str, path: &str, json: &str) -> Vec<u8> {
        format!("{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:17321\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{json}", json.len()).into_bytes()
    }

    fn done(buf: &[u8]) -> Outcome {
        match interpret(buf) {
            ReadState::Done(outcome) => outcome,
            ReadState::Partial => panic!("请求应当已经完整"),
        }
    }

    #[test]
    fn post_notify_accepts_the_documented_json() {
        let outcome = done(&request("POST", "/notify", r#"{"title":"构建完成","body":"yunyu 已编译"}"#));
        assert_eq!(outcome.status, 200);
        assert_eq!(outcome.body, r#"{"ok":true}"#);
        assert_eq!(outcome.notice, Some(Notice { title: "构建完成".into(), body: "yunyu 已编译".into(), duration: 8.0 }));
    }

    #[test]
    fn missing_title_unknown_path_and_get_are_rejected() {
        let missing = done(&request("POST", "/notify", r#"{"body":"只有正文"}"#));
        assert_eq!(missing.status, 400);
        assert!(missing.notice.is_none());
        assert_eq!(done(&request("POST", "/other", r#"{"title":"构建完成"}"#)).status, 404);
        assert_eq!(done(&request("GET", "/notify", "")).status, 405);
    }

    #[test]
    fn duration_is_clamped_and_extra_fields_are_ignored() {
        let outcome = done(&request("POST", "/notify", r#"{"title":"完成","body":"好了","duration":120,"source":"ci"}"#));
        assert_eq!(outcome.notice.unwrap().duration, 30.0);
        let short = done(&request("POST", "/notify", r#"{"title":"完成","duration":0.1}"#));
        assert_eq!(short.notice.unwrap().duration, 2.0);
    }

    #[test]
    fn oversized_or_incomplete_requests_do_not_wait_for_a_huge_body() {
        let huge = b"POST /notify HTTP/1.1\r\nContent-Length: 9000\r\n\r\n";
        assert_eq!(done(huge).status, 413);
        let partial = b"POST /notify HTTP/1.1\r\nContent-Length: 4\r\n\r\n{";
        assert!(matches!(interpret(partial), ReadState::Partial));
    }

    #[test]
    fn localhost_post_is_queued_and_a_full_queue_returns_503() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let (tx, rx) = mpsc::sync_channel(1);
        let server = thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            handle(stream, &tx, &|| {});
            let (stream, _) = listener.accept().unwrap();
            handle(stream, &tx, &|| {});
        });
        let body = r#"{"title":"构建完成","body":"yunyu 已编译"}"#;
        let mut first = TcpStream::connect(addr).unwrap();
        first.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        write!(first, "POST /notify HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
        first.flush().unwrap();
        let mut response = String::new();
        first.read_to_string(&mut response).unwrap();
        assert!(response.starts_with("HTTP/1.1 200"), "{response}");
        assert!(response.contains(r#""ok":true"#));
        let mut second = TcpStream::connect(addr).unwrap();
        second.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        write!(second, "POST /notify HTTP/1.1\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
        second.flush().unwrap();
        response.clear();
        second.read_to_string(&mut response).unwrap();
        assert!(response.starts_with("HTTP/1.1 503"), "{response}");
        assert_eq!(rx.recv_timeout(Duration::from_secs(2)).unwrap().title, "构建完成");
        server.join().unwrap();
    }
}
