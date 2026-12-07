use std::collections::{HashMap, HashSet};
use std::os::unix::fs::PermissionsExt;
use std::path::{Component, Path, PathBuf};
use std::process::{ExitStatus, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use base64::Engine;
use core_foundation::base::{CFType, TCFType};
use core_foundation::data::CFData;
use core_foundation::dictionary::CFDictionary;
use core_foundation::string::CFString;
use core_foundation_sys::string::CFStringRef;
use security_framework::base::Error as SecurityError;
use security_framework_sys::access_control::kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly;
use security_framework_sys::base::{errSecDuplicateItem, errSecSuccess};
use security_framework_sys::item::{
    kSecAttrAccount, kSecAttrService, kSecClass, kSecClassGenericPassword, kSecValueData,
};
use security_framework_sys::keychain_item::{SecItemAdd, SecItemDelete, SecItemUpdate};
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, RunEvent, State, WindowEvent};
use tauri_plugin_notification::NotificationExt;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, watch, Notify, OnceCell};

const SERVICE: &str = "cash.slop.sloperator";
const SUPPORT_DIR: &str = "Sloperator";
const MAIN_WINDOW: &str = "main";
const TRAY: &str = "main";
const PATH_MARK: &str = "__SLOPERATOR_PATH__";
const ITEM_NOT_FOUND: i32 = -25300;
const PATH_WAIT: Duration = Duration::from_secs(30);
const PATH_RETRY: Duration = Duration::from_secs(60);
const ANSWER_WAIT: u64 = 30;
const INSTALL_TIMEOUT: u64 = 300;
const GRACE: Duration = Duration::from_secs(2);
const STOP_WAIT: Duration = Duration::from_secs(6);
const TTY_PAUSE: Duration = Duration::from_millis(250);
const TRAY_LINES: usize = 8;
const MAX_READ_BYTES: u64 = 16 * 1024 * 1024;
const MAX_RESPONSE_BYTES: usize = 16 * 1024 * 1024;
const MAX_OUTPUT_BYTES: usize = 8 * 1024 * 1024;
const MAX_LINE_BYTES: usize = 1024 * 1024;
const MAX_REDIRECTS: usize = 10;

const ALLOWED_PROGRAMS: &[&str] = &["claude", "codex", "grok", "agy", "gh", "git", "boat", "ssh"];

const ALLOWED_HOSTS: &[&str] = &[
    "api.github.com",
    "github.com",
    "slop.cash",
    "app.slop.cash",
    "api.slop.cash",
    "identity.slop.cash",
    "objects.githubusercontent.com",
    "raw.githubusercontent.com",
];

const ALLOWED_HOST_SUFFIXES: &[&str] =
    &[".actions.githubusercontent.com", ".blob.core.windows.net"];

static WRITE_SEQ: AtomicU64 = AtomicU64::new(0);
static INSTALL_SEQ: AtomicU64 = AtomicU64::new(0);

extern "C" {
    fn proc_listchildpids(
        ppid: libc::pid_t,
        buffer: *mut libc::c_void,
        buffersize: libc::c_int,
    ) -> libc::c_int;
    static kSecAttrAccessible: CFStringRef;
}

#[derive(Default)]
struct Found {
    path: Option<String>,
    tried: Option<Instant>,
}

struct Running {
    pid: i32,
    stop: watch::Sender<bool>,
    done: watch::Receiver<bool>,
    tell: Option<mpsc::UnboundedSender<Say>>,
}

#[derive(Default)]
struct Host {
    path: tokio::sync::Mutex<Found>,
    http: OnceCell<reqwest::Client>,
    running: Mutex<HashMap<String, Running>>,
}

struct RunGuard<'a> {
    host: &'a Host,
    id: String,
    done: watch::Sender<bool>,
}

impl Drop for RunGuard<'_> {
    fn drop(&mut self) {
        if let Ok(mut running) = self.host.running.lock() {
            running.remove(&self.id);
        }
        self.done.send_replace(true);
    }
}

struct ProcessTree {
    pids: Vec<i32>,
    pgids: Vec<i32>,
}

impl ProcessTree {
    fn extend(&mut self, other: ProcessTree) {
        for pid in other.pids {
            if !self.pids.contains(&pid) {
                self.pids.push(pid);
            }
        }
        for pgid in other.pgids {
            if !self.pgids.contains(&pgid) {
                self.pgids.push(pgid);
            }
        }
    }
}

enum Say {
    Text(Vec<u8>),
    Close,
}

enum End {
    Exited(std::io::Result<ExitStatus>),
    Answered,
    Stopped,
    TimedOut,
}

#[derive(Deserialize)]
struct RunCommand {
    id: String,
    program: String,
    #[serde(default)]
    args: Vec<String>,
    #[serde(default)]
    env: HashMap<String, String>,
    cwd: Option<String>,
    input: Option<String>,
    until: Option<Vec<u64>>,
    timeout: Option<u64>,
    #[serde(default)]
    tty: bool,
    #[serde(default)]
    mixed: bool,
}

#[derive(Clone, Serialize)]
struct Ran {
    code: i32,
    out: String,
    err: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
struct Failure {
    reason: &'static str,
    why: String,
}

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum Heard {
    Line { text: String },
    Done { ran: Ran },
    Failed { failure: Failure },
}

#[derive(Deserialize)]
struct Ask {
    method: String,
    url: String,
    #[serde(default)]
    headers: HashMap<String, String>,
    body: Option<String>,
    base64: Option<String>,
    file: Option<String>,
    #[serde(default)]
    binary: bool,
    timeout: Option<u64>,
}

#[derive(Serialize)]
struct Answer {
    status: u16,
    body: String,
    headers: HashMap<String, String>,
}

fn failed(why: impl ToString) -> Failure {
    Failure {
        reason: "Failed",
        why: why.to_string(),
    }
}

fn home() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_default()
}

fn login_shell_command(shell: &str) -> (String, Vec<String>) {
    let name = Path::new(shell)
        .file_name()
        .and_then(|part| part.to_str())
        .unwrap_or("");
    match name {
        "fish" => (
            shell.to_owned(),
            vec![
                "-l".to_owned(),
                "-i".to_owned(),
                "-c".to_owned(),
                format!("printf '{PATH_MARK}%s{PATH_MARK}' (string join : -- $PATH)"),
            ],
        ),
        "zsh" | "bash" | "sh" | "dash" | "ksh" | "mksh" => (
            shell.to_owned(),
            vec![
                "-lic".to_owned(),
                format!("printf '{PATH_MARK}%s{PATH_MARK}' \"$PATH\""),
            ],
        ),
        _ => (
            "/bin/zsh".to_owned(),
            vec![
                "-lic".to_owned(),
                format!("printf '{PATH_MARK}%s{PATH_MARK}' \"$PATH\""),
            ],
        ),
    }
}

async fn ask_shell_path(program: &str, args: &[String]) -> Option<String> {
    let asked = Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .output();
    let output = tokio::time::timeout(PATH_WAIT, asked).await.ok()?.ok()?;
    let printed = String::from_utf8_lossy(&output.stdout).into_owned();
    let path = printed.split(PATH_MARK).nth(1)?;
    (!path.is_empty()).then(|| path.to_owned())
}

async fn login_shell_path() -> Option<String> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let (program, args) = login_shell_command(&shell);
    if let Some(path) = ask_shell_path(&program, &args).await {
        return Some(path);
    }
    if program != "/bin/zsh" {
        let (fallback, fallback_args) = login_shell_command("/bin/zsh");
        return ask_shell_path(&fallback, &fallback_args).await;
    }
    None
}

fn widened(found: &str) -> String {
    let near = [
        ".local/bin",
        ".bun/bin",
        ".grok/bin",
        ".asdf/shims",
        ".cargo/bin",
        ".npm-global/bin",
    ]
    .map(|part| home().join(part).to_string_lossy().into_owned());
    let far = [
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        "/bin",
        "/usr/sbin",
        "/sbin",
    ]
    .map(str::to_owned);
    let mut parts: Vec<String> = Vec::new();
    for part in found.split(':').map(str::to_owned).chain(near).chain(far) {
        if !part.is_empty() && !parts.contains(&part) {
            parts.push(part);
        }
    }
    parts.join(":")
}

async fn path_of(host: &Host) -> String {
    let mut found = host.path.lock().await;
    if let Some(path) = &found.path {
        return path.clone();
    }
    let waiting = found
        .tried
        .is_some_and(|tried| tried.elapsed() < PATH_RETRY);
    if !waiting {
        found.tried = Some(Instant::now());
        if let Some(asked) = login_shell_path().await {
            let path = widened(&asked);
            found.path = Some(path.clone());
            return path;
        }
    }
    widened(&std::env::var("PATH").unwrap_or_default())
}

async fn invalidate_path(host: &Host) {
    let mut found = host.path.lock().await;
    found.path = None;
    found.tried = None;
}

fn runs(file: &Path) -> bool {
    std::fs::metadata(file)
        .is_ok_and(|kept| kept.is_file() && kept.permissions().mode() & 0o111 != 0)
}

fn is_allowed_program(program: &str) -> bool {
    !program.contains('/') && !program.contains("..") && ALLOWED_PROGRAMS.contains(&program)
}

fn locate_tool(program: &str, path: &str) -> Option<PathBuf> {
    if program.is_empty() || program.contains('/') || program.contains("..") {
        return None;
    }
    path.split(':')
        .filter(|part| !part.is_empty())
        .map(|part| Path::new(part).join(program))
        .find(|file| runs(file))
}

fn located(program: &str, path: &str) -> Option<PathBuf> {
    if !is_allowed_program(program) {
        return None;
    }
    locate_tool(program, path)
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct InstallSpec {
    program: PathBuf,
    args: Vec<String>,
}

fn is_installable_program(program: &str) -> bool {
    matches!(
        program,
        "claude" | "codex" | "grok" | "agy" | "gh" | "git" | "boat"
    )
}

fn install_plan(program: &str, path: &str) -> Result<InstallSpec, Failure> {
    match program {
        "gh" => {
            let brew = locate_tool("brew", path).ok_or_else(|| Failure {
                reason: "Missing",
                why: "Homebrew is required to install gh (install Homebrew from https://brew.sh or download gh from https://cli.github.com)".to_owned(),
            })?;
            Ok(InstallSpec {
                program: brew,
                args: vec!["install".to_owned(), "gh".to_owned()],
            })
        }
        "git" => {
            if let Some(brew) = locate_tool("brew", path) {
                Ok(InstallSpec {
                    program: brew,
                    args: vec!["install".to_owned(), "git".to_owned()],
                })
            } else {
                Ok(InstallSpec {
                    program: PathBuf::from("/usr/bin/xcode-select"),
                    args: vec!["--install".to_owned()],
                })
            }
        }
        "claude" => {
            if let Some(npm) = locate_tool("npm", path) {
                Ok(InstallSpec {
                    program: npm,
                    args: vec![
                        "install".to_owned(),
                        "-g".to_owned(),
                        "@anthropic-ai/claude-code".to_owned(),
                    ],
                })
            } else {
                Ok(InstallSpec {
                    program: PathBuf::from("/bin/bash"),
                    args: vec![
                        "-c".to_owned(),
                        "curl -fsSL https://claude.ai/install.sh | bash".to_owned(),
                    ],
                })
            }
        }
        "codex" => {
            if let Some(npm) = locate_tool("npm", path) {
                Ok(InstallSpec {
                    program: npm,
                    args: vec![
                        "install".to_owned(),
                        "-g".to_owned(),
                        "@openai/codex".to_owned(),
                    ],
                })
            } else if let Some(brew) = locate_tool("brew", path) {
                Ok(InstallSpec {
                    program: brew,
                    args: vec![
                        "install".to_owned(),
                        "--cask".to_owned(),
                        "codex".to_owned(),
                    ],
                })
            } else {
                Err(Failure {
                    reason: "Missing",
                    why: "npm or Homebrew is required to install codex".to_owned(),
                })
            }
        }
        "grok" => Ok(InstallSpec {
            program: PathBuf::from("/bin/bash"),
            args: vec![
                "-c".to_owned(),
                "curl -fsSL https://x.ai/cli/install.sh | bash".to_owned(),
            ],
        }),
        "agy" => Ok(InstallSpec {
            program: PathBuf::from("/bin/bash"),
            args: vec![
                "-c".to_owned(),
                "curl -fsSL https://antigravity.google/cli/install.sh | bash".to_owned(),
            ],
        }),
        "boat" => Ok(InstallSpec {
            program: PathBuf::from("/bin/sh"),
            args: vec![
                "-c".to_owned(),
                "curl -fsSL https://boat.dev/install | sh".to_owned(),
            ],
        }),
        _ => Err(failed(format!("{program} is not an installable program"))),
    }
}

fn valid_subdomain_prefix(prefix: &str) -> bool {
    !prefix.is_empty()
        && prefix.split('.').all(|label| {
            !label.is_empty()
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
        })
}

fn is_allowed_host(host: &str) -> bool {
    let lowered = host.to_ascii_lowercase();
    if ALLOWED_HOSTS.contains(&lowered.as_str()) {
        return true;
    }
    ALLOWED_HOST_SUFFIXES.iter().any(|suffix| {
        lowered
            .strip_suffix(suffix)
            .is_some_and(valid_subdomain_prefix)
    })
}

fn validate_url(url: &reqwest::Url) -> Result<(), Failure> {
    if url.scheme() != "https" {
        return Err(failed(format!("{} requests are not allowed", url.scheme())));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(failed("credentials in request URLs are not allowed"));
    }
    if let Some(port) = url.port() {
        if port != 443 {
            return Err(failed(format!("port {port} is not allowed")));
        }
    }
    let host = url
        .host_str()
        .ok_or_else(|| failed("request URL has no host"))?;
    if !is_allowed_host(host) {
        return Err(failed(format!("host {host} is not allowed")));
    }
    Ok(())
}

fn validate_request_url(raw: &str) -> Result<reqwest::Url, Failure> {
    let parsed = reqwest::Url::parse(raw).map_err(failed)?;
    validate_url(&parsed)?;
    Ok(parsed)
}

fn request_error_reason(is_timeout: bool, is_connect: bool) -> &'static str {
    if is_timeout {
        "TimedOut"
    } else if is_connect {
        "Offline"
    } else {
        "Failed"
    }
}

fn child_pids(ppid: i32) -> Vec<i32> {
    if ppid <= 0 {
        return Vec::new();
    }
    let count = unsafe { proc_listchildpids(ppid, std::ptr::null_mut(), 0) };
    if count <= 0 {
        return Vec::new();
    }
    let capacity = usize::try_from(count).unwrap_or(0).saturating_add(16);
    let mut pids = vec![0i32; capacity];
    let byte_len =
        i32::try_from(pids.len().saturating_mul(std::mem::size_of::<i32>())).unwrap_or(i32::MAX);
    let written =
        unsafe { proc_listchildpids(ppid, pids.as_mut_ptr().cast::<libc::c_void>(), byte_len) };
    if written <= 0 {
        return Vec::new();
    }
    let valid = usize::try_from(written).unwrap_or(0).min(pids.len());
    pids.truncate(valid);
    pids.retain(|&pid| pid > 0 && pid != ppid);
    pids
}

fn collect_tree(root: i32) -> ProcessTree {
    let our_pid = std::process::id() as i32;
    let our_pgid = unsafe { libc::getpgrp() };
    let mut seen = HashSet::new();
    let mut order = Vec::new();
    let mut pgids = Vec::new();
    let mut pgid_seen = HashSet::new();
    if root <= 0 || root == our_pid {
        return ProcessTree { pids: order, pgids };
    }
    let mut stack = vec![(root, false)];
    while let Some((pid, expanded)) = stack.pop() {
        if expanded {
            order.push(pid);
            let pgid = unsafe { libc::getpgid(pid) };
            if pgid > 0 && pgid != our_pgid && pgid_seen.insert(pgid) {
                pgids.push(pgid);
            }
            continue;
        }
        if !seen.insert(pid) || pid == our_pid {
            continue;
        }
        stack.push((pid, true));
        for child in child_pids(pid) {
            if !seen.contains(&child) {
                stack.push((child, false));
            }
        }
    }
    ProcessTree { pids: order, pgids }
}

fn signal_tree(tree: &ProcessTree, sig: libc::c_int) {
    for &pgid in &tree.pgids {
        if pgid > 0 {
            unsafe {
                libc::killpg(pgid, sig);
            }
        }
    }
    for &pid in &tree.pids {
        if pid > 0 {
            unsafe {
                libc::kill(pid, sig);
            }
        }
    }
}

fn pid_alive(pid: i32) -> bool {
    if pid <= 0 {
        return false;
    }
    let rc = unsafe { libc::kill(pid, 0) };
    rc == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
}

fn plain(raw: &[u8]) -> String {
    let text = String::from_utf8_lossy(raw);
    let mut kept = String::with_capacity(text.len());
    let mut letters = text.chars().peekable();
    while let Some(letter) = letters.next() {
        if letter != '\u{1b}' {
            if letter == '\t' || !letter.is_control() {
                kept.push(letter);
            }
            continue;
        }
        match letters.next() {
            Some('[') => {
                for inner in letters.by_ref() {
                    if ('\u{40}'..='\u{7e}').contains(&inner) {
                        break;
                    }
                }
            }
            Some(']') => {
                while let Some(inner) = letters.next() {
                    if inner == '\u{7}' {
                        break;
                    }
                    if inner == '\u{1b}' {
                        letters.next();
                        break;
                    }
                }
            }
            _ => {}
        }
    }
    kept.trim().to_owned()
}

fn push_bounded(kept: &Mutex<Vec<u8>>, bytes: &[u8], limit: usize) {
    if let Ok(mut all) = kept.lock() {
        let remaining = limit.saturating_sub(all.len());
        if remaining > 0 {
            let take = bytes.len().min(remaining);
            all.extend_from_slice(&bytes[..take]);
        }
    }
}

async fn piped<R: AsyncRead + Unpin>(
    source: R,
    kept: &Mutex<Vec<u8>>,
    limit: usize,
    mut each: impl FnMut(&str),
) {
    let mut reader = BufReader::new(source);
    let mut line = Vec::new();
    loop {
        let available = match reader.fill_buf().await {
            Ok([]) | Err(_) => break,
            Ok(buf) => buf,
        };
        let space = MAX_LINE_BYTES.saturating_sub(line.len());
        let (take, emit) = if let Some(pos) = available.iter().position(|&byte| byte == b'\n') {
            ((pos + 1).min(space), true)
        } else {
            let take = available.len().min(space);
            (take, line.len() + take >= MAX_LINE_BYTES)
        };
        line.extend_from_slice(&available[..take]);
        reader.consume(take);
        if emit {
            push_bounded(kept, &line, limit);
            each(String::from_utf8_lossy(&line).trim_end_matches(['\n', '\r']));
            line.clear();
        }
    }
    if !line.is_empty() {
        push_bounded(kept, &line, limit);
        each(String::from_utf8_lossy(&line).trim_end_matches(['\n', '\r']));
    }
}

async fn typed<R: AsyncRead + Unpin>(
    mut source: R,
    kept: &Mutex<Vec<u8>>,
    limit: usize,
    mut each: impl FnMut(&str),
) {
    let mut chunk = [0u8; 4096];
    let mut line: Vec<u8> = Vec::new();
    let mut said = |line: &mut Vec<u8>| {
        let text = plain(line);
        line.clear();
        if text.is_empty() {
            return;
        }
        push_bounded(kept, text.as_bytes(), limit);
        push_bounded(kept, b"\n", limit);
        each(&text);
    };
    loop {
        match tokio::time::timeout(TTY_PAUSE, source.read(&mut chunk)).await {
            Err(_) => said(&mut line),
            Ok(Ok(read)) if read > 0 => {
                for byte in &chunk[..read] {
                    if matches!(byte, b'\n' | b'\r') {
                        said(&mut line);
                    } else {
                        line.push(*byte);
                        if line.len() >= MAX_LINE_BYTES {
                            said(&mut line);
                        }
                    }
                }
            }
            Ok(_) => break,
        }
    }
    said(&mut line);
}

fn answers(line: &str) -> Option<u64> {
    let value: serde_json::Value = serde_json::from_str(line).ok()?;
    let told = value.as_object()?;
    (told.contains_key("result") || told.contains_key("error"))
        .then(|| told.get("id")?.as_u64())
        .flatten()
}

async fn ended<F: std::future::Future<Output = std::io::Result<ExitStatus>> + Unpin>(
    pid: i32,
    pump: &mut F,
) {
    let mut tree = collect_tree(pid);
    signal_tree(&tree, libc::SIGTERM);
    let deadline = Instant::now() + GRACE;
    let exited = tokio::time::timeout_at(deadline.into(), &mut *pump)
        .await
        .is_ok();
    if exited {
        while Instant::now() < deadline
            && tree
                .pids
                .iter()
                .any(|&child| child != pid && pid_alive(child))
        {
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }
    let still_alive = !exited
        || tree
            .pids
            .iter()
            .any(|&child| child != pid && pid_alive(child));
    if still_alive {
        let seeds: Vec<i32> = std::iter::once(pid)
            .chain(tree.pids.iter().copied())
            .collect();
        for seed in seeds {
            tree.extend(collect_tree(seed));
        }
        signal_tree(&tree, libc::SIGKILL);
        if !exited {
            let _ = tokio::time::timeout(GRACE, pump).await;
        } else {
            let kill_deadline = Instant::now() + Duration::from_millis(500);
            while Instant::now() < kill_deadline
                && tree
                    .pids
                    .iter()
                    .any(|&child| child != pid && pid_alive(child))
            {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        }
    }
}

fn register_command<'a>(
    host: &'a Host,
    id: &str,
) -> Result<(RunGuard<'a>, watch::Receiver<bool>), Failure> {
    let (stop_tx, stop_rx) = watch::channel(false);
    let (done_tx, done_rx) = watch::channel(false);
    let mut running = host.running.lock().map_err(failed)?;
    if running.contains_key(id) {
        return Err(failed(format!("command {id} is already running")));
    }
    running.insert(
        id.to_owned(),
        Running {
            pid: 0,
            stop: stop_tx,
            done: done_rx,
            tell: None,
        },
    );
    Ok((
        RunGuard {
            host,
            id: id.to_owned(),
            done: done_tx,
        },
        stop_rx,
    ))
}

async fn spawned(host: &Host, command: RunCommand, heard: &Channel<Heard>) -> Result<Ran, Failure> {
    if !is_allowed_program(&command.program) {
        return Err(failed(format!(
            "{} is not an allowed program",
            command.program
        )));
    }
    let (_guard, mut stop_rx) = register_command(host, &command.id)?;
    let path = tokio::select! {
        path = path_of(host) => path,
        _ = stop_rx.wait_for(|&stopped| stopped) => {
            return Err(Failure {
                reason: "Stopped",
                why: format!("{} was stopped", command.program),
            });
        }
    };
    if *stop_rx.borrow() {
        return Err(Failure {
            reason: "Stopped",
            why: format!("{} was stopped", command.program),
        });
    }
    let program = located(&command.program, &path).ok_or_else(|| Failure {
        reason: "Missing",
        why: format!("{} is not installed", command.program),
    })?;
    let mut process = if command.tty {
        let mut wrapped = Command::new("/usr/bin/script");
        wrapped.args(["-q", "/dev/null"]).arg(&program);
        wrapped
    } else {
        Command::new(&program)
    };
    process
        .args(&command.args)
        .env("PATH", &path)
        .envs(&command.env)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0)
        .kill_on_drop(true);
    if command.tty {
        process.env("TERM", "xterm-256color");
    }
    if let Some(cwd) = &command.cwd {
        tokio::fs::create_dir_all(cwd)
            .await
            .map_err(|error| failed(format!("{cwd}: {error}")))?;
        process.current_dir(cwd);
    }
    if *stop_rx.borrow() {
        return Err(Failure {
            reason: "Stopped",
            why: format!("{} was stopped", command.program),
        });
    }
    let mut child = process
        .spawn()
        .map_err(|error| failed(format!("{}: {error}", command.program)))?;
    let pid = child
        .id()
        .and_then(|pid| i32::try_from(pid).ok())
        .unwrap_or(0);
    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| failed("stdin was not piped"))?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| failed("stdout was not piped"))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| failed("stderr was not piped"))?;

    let (tell, mut told) = mpsc::unbounded_channel::<Say>();
    if let Ok(mut running) = host.running.lock() {
        if let Some(entry) = running.get_mut(&command.id) {
            entry.pid = pid;
            entry.tell = Some(tell.clone());
        }
    }

    let input = command.input.unwrap_or_default();
    let open = command.tty || command.until.is_some();
    let writer = tokio::spawn(async move {
        let _ = stdin.write_all(input.as_bytes()).await;
        let _ = stdin.flush().await;
        if open {
            while let Some(Say::Text(text)) = told.recv().await {
                if stdin.write_all(&text).await.is_err() {
                    break;
                }
                let _ = stdin.flush().await;
            }
        }
        let _ = stdin.shutdown().await;
    });

    let out = Mutex::new(Vec::new());
    let err = Mutex::new(Vec::new());
    let answered = Notify::new();
    let waited: Mutex<HashSet<u64>> = Mutex::new(command.until.iter().flatten().copied().collect());
    let waits = command.until.is_some();
    let say = |text: &str| {
        let _ = heard.send(Heard::Line {
            text: text.to_owned(),
        });
    };
    let printed = |line: &str| {
        say(line);
        if !waits {
            return;
        }
        if let (Some(id), Ok(mut left)) = (answers(line), waited.lock()) {
            left.remove(&id);
            if left.is_empty() {
                answered.notify_one();
            }
        }
    };
    let complained = |line: &str| {
        if command.mixed {
            say(line);
        }
    };
    let status = {
        let pump = async {
            if command.tty {
                tokio::join!(
                    typed(stdout, &out, MAX_OUTPUT_BYTES, printed),
                    piped(stderr, &err, MAX_OUTPUT_BYTES, complained)
                );
            } else {
                tokio::join!(
                    piped(stdout, &out, MAX_OUTPUT_BYTES, printed),
                    piped(stderr, &err, MAX_OUTPUT_BYTES, complained)
                );
            }
            child.wait().await
        };
        tokio::pin!(pump);
        let limit = command.timeout.or(waits.then_some(ANSWER_WAIT));
        let late = async {
            match limit {
                Some(seconds) => tokio::time::sleep(Duration::from_secs(seconds)).await,
                None => std::future::pending().await,
            }
        };
        let end = tokio::select! {
            status = &mut pump => End::Exited(status),
            () = answered.notified() => End::Answered,
            _ = stop_rx.wait_for(|&stopped| stopped) => End::Stopped,
            () = late => End::TimedOut,
        };
        match end {
            End::Exited(status) => status
                .map(|status| status.code().unwrap_or(-1))
                .map_err(failed),
            End::Answered => {
                let _ = tell.send(Say::Close);
                if tokio::time::timeout(Duration::from_secs(1), &mut pump)
                    .await
                    .is_err()
                {
                    ended(pid, &mut pump).await;
                }
                Ok(0)
            }
            End::Stopped => {
                ended(pid, &mut pump).await;
                Err(Failure {
                    reason: "Stopped",
                    why: format!("{} was stopped", command.program),
                })
            }
            End::TimedOut => {
                ended(pid, &mut pump).await;
                Err(Failure {
                    reason: "TimedOut",
                    why: format!(
                        "{} did not finish in {} s",
                        command.program,
                        limit.unwrap_or_default()
                    ),
                })
            }
        }
    };
    writer.abort();
    let text = |kept: Mutex<Vec<u8>>| {
        String::from_utf8_lossy(&kept.into_inner().unwrap_or_default()).into_owned()
    };
    Ok(Ran {
        code: status?,
        out: text(out),
        err: text(err),
    })
}

async fn stop_command(host: &Host, id: &str) {
    let done = if let Ok(running) = host.running.lock() {
        running.get(id).map(|found| {
            found.stop.send_replace(true);
            found.done.clone()
        })
    } else {
        None
    };
    if let Some(mut done) = done {
        let _ = tokio::time::timeout(STOP_WAIT, done.wait_for(|&finished| finished)).await;
    }
}

async fn reset_commands(host: &Host) {
    let pending: Vec<watch::Receiver<bool>> = if let Ok(running) = host.running.lock() {
        running
            .values()
            .map(|found| {
                found.stop.send_replace(true);
                found.done.clone()
            })
            .collect()
    } else {
        Vec::new()
    };
    let deadline = Instant::now() + STOP_WAIT;
    for mut done in pending {
        let _ = tokio::time::timeout_at(deadline.into(), done.wait_for(|&finished| finished)).await;
    }
}

fn collect_running_trees(host: &Host) -> ProcessTree {
    let mut combined = ProcessTree {
        pids: Vec::new(),
        pgids: Vec::new(),
    };
    if let Ok(running) = host.running.lock() {
        for found in running.values() {
            if found.pid > 0 {
                combined.extend(collect_tree(found.pid));
            }
        }
    }
    combined
}

#[tauri::command]
async fn host_run(
    host: State<'_, Host>,
    command: RunCommand,
    heard: Channel<Heard>,
) -> Result<(), Failure> {
    let last = match spawned(&host, command, &heard).await {
        Ok(ran) => Heard::Done { ran },
        Err(failure) => Heard::Failed { failure },
    };
    heard.send(last).map_err(failed)
}

async fn run_install(
    host: &Host,
    program: &str,
    id: &str,
    on_event: &Channel<Heard>,
) -> Result<Ran, Failure> {
    if !is_installable_program(program) {
        return Err(failed(format!("{program} is not an installable program")));
    }
    let (_guard, mut stop_rx) = register_command(host, id)?;
    let path = tokio::select! {
        path = path_of(host) => path,
        _ = stop_rx.wait_for(|&stopped| stopped) => {
            return Err(Failure {
                reason: "Stopped",
                why: format!("install {program} was stopped"),
            });
        }
    };
    if *stop_rx.borrow() {
        return Err(Failure {
            reason: "Stopped",
            why: format!("install {program} was stopped"),
        });
    }
    let spec = install_plan(program, &path)?;
    let mut process = Command::new(&spec.program);
    process
        .args(&spec.args)
        .env("PATH", &path)
        .env("HOMEBREW_NO_AUTO_UPDATE", "1")
        .env("NONINTERACTIVE", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0)
        .kill_on_drop(true);
    if *stop_rx.borrow() {
        return Err(Failure {
            reason: "Stopped",
            why: format!("install {program} was stopped"),
        });
    }
    let mut child = process
        .spawn()
        .map_err(|error| failed(format!("install {program}: {error}")))?;
    let pid = child
        .id()
        .and_then(|pid| i32::try_from(pid).ok())
        .unwrap_or(0);
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| failed("stdout was not piped"))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| failed("stderr was not piped"))?;
    if let Ok(mut running) = host.running.lock() {
        if let Some(entry) = running.get_mut(id) {
            entry.pid = pid;
        }
    }
    let out = Mutex::new(Vec::new());
    let err = Mutex::new(Vec::new());
    let say = |text: &str| {
        let _ = on_event.send(Heard::Line {
            text: text.to_owned(),
        });
    };
    let status = {
        let pump = async {
            tokio::join!(
                piped(stdout, &out, MAX_OUTPUT_BYTES, say),
                piped(stderr, &err, MAX_OUTPUT_BYTES, say)
            );
            child.wait().await
        };
        tokio::pin!(pump);
        let late = tokio::time::sleep(Duration::from_secs(INSTALL_TIMEOUT));
        let end = tokio::select! {
            status = &mut pump => End::Exited(status),
            _ = stop_rx.wait_for(|&stopped| stopped) => End::Stopped,
            () = late => End::TimedOut,
        };
        match end {
            End::Exited(status) => status
                .map(|status| status.code().unwrap_or(-1))
                .map_err(failed),
            End::Answered => Ok(0),
            End::Stopped => {
                ended(pid, &mut pump).await;
                Err(Failure {
                    reason: "Stopped",
                    why: format!("install {program} was stopped"),
                })
            }
            End::TimedOut => {
                ended(pid, &mut pump).await;
                Err(Failure {
                    reason: "TimedOut",
                    why: format!("install {program} did not finish in {INSTALL_TIMEOUT} s"),
                })
            }
        }
    };
    let text = |kept: Mutex<Vec<u8>>| {
        String::from_utf8_lossy(&kept.into_inner().unwrap_or_default()).into_owned()
    };
    Ok(Ran {
        code: status?,
        out: text(out),
        err: text(err),
    })
}

#[tauri::command]
async fn host_install(
    host: State<'_, Host>,
    program: String,
    id: Option<String>,
    on_event: Channel<Heard>,
) -> Result<Ran, Failure> {
    let run_id = id.filter(|value| !value.is_empty()).unwrap_or_else(|| {
        let seq = INSTALL_SEQ.fetch_add(1, Ordering::Relaxed);
        format!("install-{program}-{seq}")
    });
    let outcome = run_install(&host, &program, &run_id, &on_event).await;
    invalidate_path(&host).await;
    outcome
}

#[tauri::command]
async fn host_stop(host: State<'_, Host>, id: String) -> Result<(), Failure> {
    stop_command(&host, &id).await;
    Ok(())
}

#[tauri::command]
fn host_say(host: State<'_, Host>, id: String, text: String) -> Result<(), Failure> {
    let running = host.running.lock().map_err(failed)?;
    let found = running
        .get(&id)
        .ok_or_else(|| failed("that command is not running"))?;
    let tell = found
        .tell
        .as_ref()
        .ok_or_else(|| failed("that command is not listening yet"))?;
    tell.send(Say::Text(text.into_bytes()))
        .map_err(|_| failed("that command no longer listens"))
}

#[tauri::command]
async fn host_reset(host: State<'_, Host>) -> Result<(), Failure> {
    reset_commands(&host).await;
    Ok(())
}

#[tauri::command]
async fn host_found(host: State<'_, Host>, program: String) -> Result<String, Failure> {
    let path = path_of(&host).await;
    Ok(located(&program, &path)
        .map(|file| file.to_string_lossy().into_owned())
        .unwrap_or_default())
}

fn support(app: &AppHandle) -> Result<PathBuf, Failure> {
    let dir = app.path().data_dir().map_err(failed)?.join(SUPPORT_DIR);
    std::fs::create_dir_all(&dir).map_err(failed)?;
    std::fs::canonicalize(&dir).map_err(failed)
}

fn inside_root(root: &Path, path: &str) -> Result<PathBuf, Failure> {
    let canonical_root = std::fs::canonicalize(root).map_err(failed)?;
    let asked = PathBuf::from(path);
    let straight = asked.is_absolute()
        && asked
            .components()
            .all(|part| matches!(part, Component::RootDir | Component::Normal(_)));
    if !straight {
        return Err(failed(format!(
            "{path} is outside {}",
            canonical_root.display()
        )));
    }
    let relative = asked
        .strip_prefix(&canonical_root)
        .or_else(|_| asked.strip_prefix(root))
        .map_err(|_| failed(format!("{path} is outside {}", canonical_root.display())))?;
    let mut current = canonical_root.clone();
    let mut missing = false;
    for part in relative.components() {
        current.push(part);
        if missing {
            continue;
        }
        match std::fs::symlink_metadata(&current) {
            Ok(meta) => {
                if meta.file_type().is_symlink() {
                    return Err(failed(format!("{path} traverses a symlink")));
                }
                let resolved = std::fs::canonicalize(&current).map_err(failed)?;
                if !resolved.starts_with(&canonical_root) {
                    return Err(failed(format!(
                        "{path} is outside {}",
                        canonical_root.display()
                    )));
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                missing = true;
            }
            Err(error) => return Err(failed(error)),
        }
    }
    Ok(current)
}

fn inside(app: &AppHandle, path: &str) -> Result<PathBuf, Failure> {
    inside_root(&support(app)?, path)
}

async fn write_file_in(root: &Path, path: &str, text: &str) -> Result<(), Failure> {
    let canonical_root = std::fs::canonicalize(root).map_err(failed)?;
    let file = inside_root(root, path)?;
    if file == canonical_root {
        return Err(failed("cannot overwrite the support directory"));
    }
    let folder = file
        .parent()
        .ok_or_else(|| failed("path has no parent directory"))?;
    tokio::fs::create_dir_all(folder).await.map_err(failed)?;
    let verified = inside_root(&canonical_root, &file.to_string_lossy())?;
    let folder = verified
        .parent()
        .ok_or_else(|| failed("path has no parent directory"))?;
    let name = verified
        .file_name()
        .and_then(|part| part.to_str())
        .unwrap_or("file");
    let seq = WRITE_SEQ.fetch_add(1, Ordering::Relaxed);
    let draft = folder.join(format!(".{name}.{}.{seq}.tmp", std::process::id()));
    let mut opened = tokio::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .custom_flags(libc::O_NOFOLLOW)
        .open(&draft)
        .await
        .map_err(failed)?;
    if let Err(error) = opened.write_all(text.as_bytes()).await {
        drop(opened);
        let _ = tokio::fs::remove_file(&draft).await;
        return Err(failed(error));
    }
    if let Err(error) = opened.flush().await {
        drop(opened);
        let _ = tokio::fs::remove_file(&draft).await;
        return Err(failed(error));
    }
    drop(opened);
    if let Err(error) = tokio::fs::rename(&draft, &verified).await {
        let _ = tokio::fs::remove_file(&draft).await;
        return Err(failed(error));
    }
    Ok(())
}

async fn read_bytes_in(
    root: &Path,
    path: &str,
    max_bytes: u64,
    allow_missing: bool,
) -> Result<Option<Vec<u8>>, Failure> {
    let file = inside_root(root, path)?;
    let opened = match tokio::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW)
        .open(&file)
        .await
    {
        Ok(opened) => opened,
        Err(error) if allow_missing && error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(None);
        }
        Err(error) => return Err(failed(error)),
    };
    let meta = opened.metadata().await.map_err(failed)?;
    if !meta.is_file() {
        return Err(failed(format!("{path} is not a regular file")));
    }
    if meta.len() > max_bytes {
        return Err(failed(format!("{path} exceeds the {max_bytes} byte limit")));
    }
    let mut bytes = Vec::with_capacity(usize::try_from(meta.len()).unwrap_or(0));
    opened
        .take(max_bytes.saturating_add(1))
        .read_to_end(&mut bytes)
        .await
        .map_err(failed)?;
    if bytes.len() as u64 > max_bytes {
        return Err(failed(format!("{path} exceeds the {max_bytes} byte limit")));
    }
    Ok(Some(bytes))
}

#[tauri::command]
async fn host_write(app: AppHandle, path: String, text: String) -> Result<(), Failure> {
    write_file_in(&support(&app)?, &path, &text).await
}

#[tauri::command]
async fn host_read(app: AppHandle, path: String) -> Result<String, Failure> {
    match read_bytes_in(&support(&app)?, &path, MAX_READ_BYTES, true).await? {
        Some(bytes) => Ok(String::from_utf8_lossy(&bytes).into_owned()),
        None => Ok(String::new()),
    }
}

#[tauri::command]
async fn host_remove(app: AppHandle, path: String) -> Result<(), Failure> {
    let root = support(&app)?;
    let file = inside_root(&root, &path)?;
    if file == root {
        return Err(failed("the support directory itself is kept"));
    }
    let removed = match tokio::fs::symlink_metadata(&file).await {
        Ok(kept) if kept.is_dir() => tokio::fs::remove_dir_all(&file).await,
        Ok(_) => tokio::fs::remove_file(&file).await,
        Err(error) => Err(error),
    };
    match removed {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(failed(error)),
        _ => Ok(()),
    }
}

#[tauri::command]
async fn host_list(app: AppHandle, path: String) -> Result<Vec<String>, Failure> {
    let mut names = Vec::new();
    let mut entries = match tokio::fs::read_dir(inside(&app, &path)?).await {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(names),
        Err(error) => return Err(failed(error)),
    };
    while let Some(entry) = entries.next_entry().await.map_err(failed)? {
        names.push(entry.file_name().to_string_lossy().into_owned());
    }
    names.sort();
    Ok(names)
}

fn build_http_client() -> reqwest::Result<reqwest::Client> {
    let redirect = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= MAX_REDIRECTS {
            attempt.error("too many redirects")
        } else if let Err(error) = validate_url(attempt.url()) {
            attempt.error(error.why)
        } else {
            attempt.follow()
        }
    });
    reqwest::Client::builder()
        .redirect(redirect)
        .connect_timeout(Duration::from_secs(20))
        .pool_idle_timeout(Duration::from_secs(30))
        .tcp_keepalive(Duration::from_secs(30))
        .build()
}

fn should_retry_http_get(method: &reqwest::Method, has_body: bool) -> bool {
    *method == reqwest::Method::GET && !has_body
}

fn is_transient_http_body_error(error: &reqwest::Error) -> bool {
    !error.is_timeout()
        && !error.is_connect()
        && (error.is_body() || error.is_decode() || error.is_request())
}

#[tauri::command]
async fn host_request(app: AppHandle, host: State<'_, Host>, ask: Ask) -> Result<Answer, Failure> {
    let url = validate_request_url(&ask.url)?;
    let client = host
        .http
        .get_or_try_init(|| async { build_http_client() })
        .await
        .map_err(failed)?;
    let method = reqwest::Method::from_bytes(ask.method.as_bytes()).map_err(failed)?;
    let body_bytes: Option<Vec<u8>> = if let Some(file) = &ask.file {
        let bytes = read_bytes_in(&support(&app)?, file, MAX_READ_BYTES, false)
            .await?
            .ok_or_else(|| failed(format!("{file} was not found")))?;
        Some(bytes)
    } else if let Some(encoded) = &ask.base64 {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .map_err(failed)?;
        Some(bytes)
    } else {
        ask.body.map(String::into_bytes)
    };
    let retryable = should_retry_http_get(&method, body_bytes.is_some());
    let timeout = Duration::from_secs(ask.timeout.unwrap_or(60));
    let unreachable = |error: reqwest::Error| Failure {
        reason: request_error_reason(error.is_timeout(), error.is_connect()),
        why: error.to_string(),
    };
    let attempts = if retryable { 2 } else { 1 };
    let mut last_error: Option<Failure> = None;
    for attempt in 0..attempts {
        let mut request = client.request(method.clone(), url.clone()).timeout(timeout);
        for (name, value) in &ask.headers {
            request = request.header(name, value);
        }
        if let Some(bytes) = &body_bytes {
            request = request.body(bytes.clone());
        }
        let mut response = match request.send().await {
            Ok(response) => response,
            Err(error) => {
                if attempt + 1 < attempts && is_transient_http_body_error(&error) {
                    tokio::time::sleep(Duration::from_millis(250)).await;
                    continue;
                }
                return Err(unreachable(error));
            }
        };
        let status = response.status().as_u16();
        let mut headers: HashMap<String, String> = HashMap::new();
        for (name, value) in response.headers() {
            let text = String::from_utf8_lossy(value.as_bytes()).into_owned();
            headers
                .entry(name.as_str().to_owned())
                .and_modify(|held| {
                    held.push_str(", ");
                    held.push_str(&text);
                })
                .or_insert(text);
        }
        if let Some(length) = response.content_length() {
            if length > MAX_RESPONSE_BYTES as u64 {
                return Err(failed(format!(
                    "response exceeds the {MAX_RESPONSE_BYTES} byte limit"
                )));
            }
        }
        let mut bytes = Vec::new();
        let mut retry_body = false;
        loop {
            match response.chunk().await {
                Ok(Some(chunk)) => {
                    if bytes.len().saturating_add(chunk.len()) > MAX_RESPONSE_BYTES {
                        return Err(failed(format!(
                            "response exceeds the {MAX_RESPONSE_BYTES} byte limit"
                        )));
                    }
                    bytes.extend_from_slice(&chunk);
                }
                Ok(None) => break,
                Err(error) => {
                    if attempt + 1 < attempts && is_transient_http_body_error(&error) {
                        retry_body = true;
                        break;
                    }
                    return Err(unreachable(error));
                }
            }
        }
        if retry_body {
            tokio::time::sleep(Duration::from_millis(250)).await;
            last_error = Some(failed("transient response body decode error"));
            continue;
        }
        let body = if ask.binary {
            base64::engine::general_purpose::STANDARD.encode(&bytes)
        } else {
            String::from_utf8_lossy(&bytes).into_owned()
        };
        return Ok(Answer {
            status,
            body,
            headers,
        });
    }
    Err(last_error.unwrap_or_else(|| failed("request failed")))
}

fn keychain_match_pairs(service: &str, name: &str) -> Vec<(CFString, CFType)> {
    vec![
        (
            unsafe { CFString::wrap_under_get_rule(kSecClass) },
            unsafe { CFString::wrap_under_get_rule(kSecClassGenericPassword) }.into_CFType(),
        ),
        (
            unsafe { CFString::wrap_under_get_rule(kSecAttrService) },
            CFString::from(service).into_CFType(),
        ),
        (
            unsafe { CFString::wrap_under_get_rule(kSecAttrAccount) },
            CFString::from(name).into_CFType(),
        ),
    ]
}

fn keychain_accessible_pair() -> (CFString, CFType) {
    (
        unsafe { CFString::wrap_under_get_rule(kSecAttrAccessible) },
        unsafe { CFString::wrap_under_get_rule(kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly) }
            .into_CFType(),
    )
}

fn keep_keychain_secret(service: &str, name: &str, value: &[u8]) -> Result<(), Failure> {
    let match_pairs = keychain_match_pairs(service, name);
    let accessible_pair = keychain_accessible_pair();
    let value_pair = (
        unsafe { CFString::wrap_under_get_rule(kSecValueData) },
        CFData::from_buffer(value).into_CFType(),
    );
    let mut add_pairs = match_pairs.clone();
    add_pairs.push(accessible_pair.clone());
    add_pairs.push(value_pair.clone());
    let add_dict = CFDictionary::from_CFType_pairs(&add_pairs);
    let status = unsafe { SecItemAdd(add_dict.as_concrete_TypeRef(), std::ptr::null_mut()) };
    if status == errSecSuccess {
        return Ok(());
    }
    if status == errSecDuplicateItem {
        let query_dict = CFDictionary::from_CFType_pairs(&match_pairs);
        let update_dict = CFDictionary::from_CFType_pairs(&[accessible_pair, value_pair]);
        let updated = unsafe {
            SecItemUpdate(
                query_dict.as_concrete_TypeRef(),
                update_dict.as_concrete_TypeRef(),
            )
        };
        if updated == errSecSuccess {
            return Ok(());
        }
        let _ = unsafe { SecItemDelete(query_dict.as_concrete_TypeRef()) };
        let added = unsafe { SecItemAdd(add_dict.as_concrete_TypeRef(), std::ptr::null_mut()) };
        if added == errSecSuccess {
            return Ok(());
        }
        return Err(failed(SecurityError::from_code(added)));
    }
    Err(failed(SecurityError::from_code(status)))
}

#[tauri::command(async)]
fn host_keep(name: String, value: String) -> Result<(), Failure> {
    if value.is_empty() {
        return match security_framework::passwords::delete_generic_password(SERVICE, &name) {
            Err(error) if error.code() != ITEM_NOT_FOUND => Err(failed(error)),
            _ => Ok(()),
        };
    }
    keep_keychain_secret(SERVICE, &name, value.as_bytes())
}

#[tauri::command(async)]
fn host_recall(name: String) -> Result<String, Failure> {
    match security_framework::passwords::get_generic_password(SERVICE, &name) {
        Ok(value) => String::from_utf8(value).map_err(failed),
        Err(error) if error.code() == ITEM_NOT_FOUND => Ok(String::new()),
        Err(error) => Err(failed(error)),
    }
}

#[tauri::command(async)]
fn host_open(url: String) -> Result<(), Failure> {
    let parsed = tauri::Url::parse(&url).map_err(failed)?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(failed(format!("{} links are not opened", parsed.scheme())));
    }
    let status = std::process::Command::new("/usr/bin/open")
        .arg(parsed.as_str())
        .status()
        .map_err(failed)?;
    if status.success() {
        Ok(())
    } else {
        Err(failed(format!("open exited with {status}")))
    }
}

#[tauri::command(async)]
fn host_support(app: AppHandle) -> Result<String, Failure> {
    Ok(support(&app)?.to_string_lossy().into_owned())
}

#[tauri::command(async)]
fn host_notify(app: AppHandle, title: String, body: String) -> Result<(), Failure> {
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(failed)
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn tray_menu(app: &AppHandle, lines: &[String]) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let mut menu = MenuBuilder::new(app);
    for (index, line) in lines.iter().take(TRAY_LINES).enumerate() {
        menu = menu.item(&MenuItemBuilder::with_id(format!("needs-{index}"), line).build(app)?);
    }
    if lines.len() > TRAY_LINES {
        let more = format!("and {} more", lines.len() - TRAY_LINES);
        menu = menu.item(&MenuItemBuilder::with_id("needs-more", more).build(app)?);
    }
    if !lines.is_empty() {
        menu = menu.separator();
    }
    menu.item(&MenuItemBuilder::with_id("open", "Open Sloperator").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("quit", "Quit").build(app)?)
        .build()
}

#[tauri::command]
fn host_attention(app: AppHandle, lines: Vec<String>) -> Result<(), Failure> {
    let tray = app
        .tray_by_id(TRAY)
        .ok_or_else(|| failed("the menu bar item is gone"))?;
    tray.set_menu(Some(tray_menu(&app, &lines).map_err(failed)?))
        .map_err(failed)?;
    tray.set_title((!lines.is_empty()).then(|| lines.len().to_string()))
        .map_err(failed)?;
    let tip = if lines.is_empty() {
        "Sloperator".to_owned()
    } else {
        format!("Sloperator: {} waiting for you", lines.len())
    };
    tray.set_tooltip(Some(tip)).map_err(failed)
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    TrayIconBuilder::with_id(TRAY)
        .icon_templated(tauri::include_image!("icons/tray.png"))
        .tooltip("Sloperator")
        .menu(&tray_menu(app, &[])?)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "quit" => app.exit(0),
            _ => show_main(app),
        })
        .build(app)?;
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app)
        }))
        .plugin(tauri_plugin_notification::init())
        .manage(Host::default())
        .invoke_handler(tauri::generate_handler![
            host_run,
            host_install,
            host_stop,
            host_say,
            host_reset,
            host_found,
            host_write,
            host_read,
            host_remove,
            host_list,
            host_request,
            host_keep,
            host_recall,
            host_open,
            host_support,
            host_notify,
            host_attention
        ])
        .setup(|app| {
            build_tray(app.handle())?;
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                path_of(&handle.state::<Host>()).await;
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == MAIN_WINDOW {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Sloperator failed to start")
        .run(|app, event| match event {
            RunEvent::Reopen { .. } => show_main(app),
            RunEvent::Exit => {
                let host = app.state::<Host>();
                let mut tree = collect_running_trees(&host);
                signal_tree(&tree, libc::SIGTERM);
                std::thread::sleep(Duration::from_millis(300));
                tree.extend(collect_running_trees(&host));
                signal_tree(&tree, libc::SIGKILL);
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;
    use std::sync::atomic::AtomicU64;

    static TEST_DIR_SEQ: AtomicU64 = AtomicU64::new(0);

    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new(label: &str) -> Self {
            let seq = TEST_DIR_SEQ.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "sloperator-test-{label}-{}-{seq}",
                std::process::id()
            ));
            std::fs::create_dir_all(&path).expect("create temp dir");
            Self { path }
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.path);
        }
    }

    #[test]
    fn inside_rejects_escapes_and_symlinks() {
        let base = TempDir::new("inside");
        let root = base.path.join("support");
        let outside = base.path.join("outside");
        std::fs::create_dir_all(root.join("nested")).expect("create root");
        std::fs::create_dir_all(&outside).expect("create outside");
        let secret = outside.join("secret.txt");
        std::fs::write(&secret, "secret").expect("write secret");
        std::fs::write(root.join("nested/ok.txt"), "ok").expect("write ok");
        symlink(&secret, root.join("leaf-link")).expect("create leaf symlink");
        symlink(&outside, root.join("dir-link")).expect("create dir symlink");
        symlink(root.join("nested/ok.txt"), root.join("internal-link"))
            .expect("create internal symlink");

        let canonical_root = std::fs::canonicalize(&root).expect("canonicalize root");
        assert_eq!(
            inside_root(&root, &root.join("nested/ok.txt").to_string_lossy()).expect("valid file"),
            canonical_root.join("nested/ok.txt")
        );
        assert_eq!(
            inside_root(&root, &root.join("new/future.txt").to_string_lossy())
                .expect("future file"),
            canonical_root.join("new/future.txt")
        );
        assert!(inside_root(&root, &secret.to_string_lossy()).is_err());
        assert!(inside_root(&root, &format!("{}/../outside/secret.txt", root.display())).is_err());
        assert!(inside_root(&root, "relative/path").is_err());
        assert!(inside_root(&root, &root.join("leaf-link").to_string_lossy()).is_err());
        assert!(inside_root(&root, &root.join("dir-link/secret.txt").to_string_lossy()).is_err());
        assert!(inside_root(&root, &root.join("dir-link/new.txt").to_string_lossy()).is_err());
        assert!(inside_root(&root, &root.join("internal-link").to_string_lossy()).is_err());
    }

    #[test]
    fn located_enforces_binary_allowlist() {
        let dir = TempDir::new("bin");
        for name in ["git", "claude", "agy", "rm", "sh"] {
            let file = dir.path.join(name);
            std::fs::write(&file, "#!/bin/sh\nexit 0\n").expect("write stub");
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755))
                .expect("chmod stub");
        }
        let search_path = dir.path.to_string_lossy().into_owned();

        assert_eq!(located("git", &search_path), Some(dir.path.join("git")));
        assert_eq!(
            located("claude", &search_path),
            Some(dir.path.join("claude"))
        );
        assert_eq!(located("agy", &search_path), Some(dir.path.join("agy")));
        assert_eq!(located("gemini", &search_path), None);
        assert_eq!(located("/bin/sh", &search_path), None);
        assert_eq!(located("rm", &search_path), None);
        assert_eq!(located("sh", &search_path), None);
        assert_eq!(located("../git", &search_path), None);
        assert_eq!(located("./git", &search_path), None);
        assert_eq!(located("", &search_path), None);
        assert!(is_allowed_program("ssh"));
        assert!(!is_allowed_program("/usr/bin/git"));
    }

    #[test]
    fn url_allowlist_blocks_ssrf_and_non_https() {
        for allowed in [
            "https://api.github.com/repos/owner/name",
            "https://github.com/login/device/code",
            "https://slop.cash/.well-known/slop/projects.json",
            "https://app.slop.cash/api/github/start",
            "https://app.slop.cash/api/github/poll",
            "https://api.slop.cash/api/v1/auth/session",
            "https://identity.slop.cash/v1/oauth/start",
            "https://objects.githubusercontent.com/github-production-release-asset/1",
            "https://raw.githubusercontent.com/owner/repo/main/README.md",
            "https://pipelinesghubeus1.actions.githubusercontent.com/logs/123",
            "https://productionresultssa0.blob.core.windows.net/actions-results/1",
            "https://API.GITHUB.COM/user",
        ] {
            assert!(
                validate_request_url(allowed).is_ok(),
                "expected allowed URL: {allowed}"
            );
        }

        for blocked in [
            "http://api.github.com/repos/owner/name",
            "http://slop.cash/api/v1/projects",
            "https://127.0.0.1/admin",
            "http://127.0.0.1:8080/",
            "https://[::1]/",
            "https://169.254.169.254/latest/meta-data/",
            "https://10.0.0.1/internal",
            "https://localhost/api",
            "https://evil-github.com/",
            "https://api.github.com.evil.com/",
            "https://app.slop.cash.evil.com/",
            "https://actions.githubusercontent.com/",
            "https://notactions.githubusercontent.com/",
            "https://blob.core.windows.net/",
            "https://evilblob.core.windows.net/",
            "https://user:pass@api.github.com/user",
            "https://api.github.com:8443/user",
            "file:///etc/passwd",
        ] {
            assert!(
                validate_request_url(blocked).is_err(),
                "expected blocked URL: {blocked}"
            );
        }
    }

    #[tokio::test]
    async fn host_write_is_atomic_0600_and_host_read_is_bounded() {
        let dir = TempDir::new("io");
        let target = dir.path.join("nested/token.json");
        let target_str = target.to_string_lossy().into_owned();

        write_file_in(&dir.path, &target_str, "{\"token\":\"abc\"}")
            .await
            .expect("write file");
        let meta = std::fs::metadata(&target).expect("stat file");
        assert_eq!(meta.permissions().mode() & 0o777, 0o600);

        let entries: Vec<_> = std::fs::read_dir(target.parent().expect("parent"))
            .expect("read dir")
            .filter_map(Result::ok)
            .collect();
        assert_eq!(entries.len(), 1);

        let concurrent = (0..8).map(|index| {
            let root = dir.path.clone();
            let path = target_str.clone();
            async move { write_file_in(&root, &path, &format!("payload-{index}")).await }
        });
        for result in futures_join_all(concurrent).await {
            result.expect("concurrent write");
        }
        let after_entries: Vec<_> = std::fs::read_dir(target.parent().expect("parent"))
            .expect("read dir")
            .filter_map(Result::ok)
            .collect();
        assert_eq!(after_entries.len(), 1);

        let missing = read_bytes_in(
            &dir.path,
            &dir.path.join("absent").to_string_lossy(),
            1024,
            true,
        )
        .await
        .expect("missing allowed");
        assert_eq!(missing, None);

        let loaded = read_bytes_in(&dir.path, &target_str, 1024, true)
            .await
            .expect("read written")
            .expect("some bytes");
        assert!(String::from_utf8_lossy(&loaded).starts_with("payload-"));

        let oversized = read_bytes_in(&dir.path, &target_str, 4, true).await;
        assert!(oversized.is_err());

        let outside_dir = TempDir::new("io-outside");
        let outside_file = outside_dir.path.join("escape.txt");
        std::fs::write(&outside_file, "nope").expect("write outside");
        let link = dir.path.join("escape-link");
        symlink(&outside_file, &link).expect("symlink");
        assert!(
            read_bytes_in(&dir.path, &link.to_string_lossy(), 1024, true)
                .await
                .is_err()
        );
        assert!(write_file_in(&dir.path, &link.to_string_lossy(), "nope")
            .await
            .is_err());
    }

    async fn futures_join_all<F, T>(iter: impl IntoIterator<Item = F>) -> Vec<T>
    where
        F: std::future::Future<Output = T> + Send + 'static,
        T: Send + 'static,
    {
        let handles: Vec<_> = iter.into_iter().map(tokio::spawn).collect();
        let mut results = Vec::with_capacity(handles.len());
        for handle in handles {
            results.push(handle.await.expect("task join"));
        }
        results
    }

    #[test]
    fn plain_strips_ansi_and_control_characters() {
        assert_eq!(plain(b"\x1b[32mhello\x1b[0m world\r\n"), "hello world");
        assert_eq!(
            plain(b"\x1b]0;window title\x07\x1b]8;;https://slop.cash\x1b\\open\x1b]8;;\x1b\\"),
            "open"
        );
        assert_eq!(plain(b"  a\tb\x01c  "), "a\tbc");
    }

    #[test]
    fn request_error_classifies_timeout_vs_offline() {
        assert_eq!(request_error_reason(true, false), "TimedOut");
        assert_eq!(request_error_reason(true, true), "TimedOut");
        assert_eq!(request_error_reason(false, true), "Offline");
        assert_eq!(request_error_reason(false, false), "Failed");
        assert!(should_retry_http_get(&reqwest::Method::GET, false));
        assert!(!should_retry_http_get(&reqwest::Method::GET, true));
        assert!(!should_retry_http_get(&reqwest::Method::POST, false));
        assert!(!should_retry_http_get(&reqwest::Method::PUT, false));
    }

    #[test]
    fn login_shell_command_handles_non_posix_and_widened_uses_asdf() {
        let (fish_bin, fish_args) = login_shell_command("/opt/homebrew/bin/fish");
        assert_eq!(fish_bin, "/opt/homebrew/bin/fish");
        assert!(fish_args.iter().any(|arg| arg.contains("string join :")));

        let (zsh_bin, zsh_args) = login_shell_command("/bin/zsh");
        assert_eq!(zsh_bin, "/bin/zsh");
        assert_eq!(zsh_args[0], "-lic");

        let (tcsh_bin, _) = login_shell_command("/bin/tcsh");
        assert_eq!(tcsh_bin, "/bin/zsh");

        let (csh_bin, _) = login_shell_command("/bin/csh");
        assert_eq!(csh_bin, "/bin/zsh");

        let path = widened("/custom/bin");
        assert!(path.contains(".local/bin"));
        assert!(path.contains(".asdf/shims"));
        assert!(path.contains(".grok/bin"));
        assert!(!path.contains(".ascii/bin"));
    }

    #[test]
    fn install_plan_enforces_allowlist_and_resolves_recipes() {
        let empty_dir = TempDir::new("install-empty");
        let empty_path = empty_dir.path.to_string_lossy().into_owned();
        for rejected in [
            "sh",
            "bash",
            "ssh",
            "rm",
            "curl",
            "gemini",
            "/bin/sh",
            "../claude",
            "",
        ] {
            assert!(!is_installable_program(rejected));
            assert!(
                install_plan(rejected, &empty_path).is_err(),
                "expected install_plan to reject {rejected}"
            );
        }

        let tools_dir = TempDir::new("install-tools");
        for name in ["npm", "brew"] {
            let file = tools_dir.path.join(name);
            std::fs::write(&file, "#!/bin/sh\nexit 0\n").expect("write stub");
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755))
                .expect("chmod stub");
        }
        let tools_path = tools_dir.path.to_string_lossy().into_owned();
        let npm_bin = tools_dir.path.join("npm");
        let brew_bin = tools_dir.path.join("brew");

        assert_eq!(
            install_plan("gh", &tools_path).expect("gh with brew"),
            InstallSpec {
                program: brew_bin.clone(),
                args: vec!["install".into(), "gh".into()],
            }
        );
        assert_eq!(
            install_plan("gh", &empty_path).unwrap_err().reason,
            "Missing"
        );
        assert_eq!(
            install_plan("git", &tools_path).expect("git with brew"),
            InstallSpec {
                program: brew_bin.clone(),
                args: vec!["install".into(), "git".into()],
            }
        );
        assert_eq!(
            install_plan("git", &empty_path).expect("git fallback"),
            InstallSpec {
                program: PathBuf::from("/usr/bin/xcode-select"),
                args: vec!["--install".into()],
            }
        );
        assert_eq!(
            install_plan("claude", &tools_path).expect("claude with npm"),
            InstallSpec {
                program: npm_bin.clone(),
                args: vec![
                    "install".into(),
                    "-g".into(),
                    "@anthropic-ai/claude-code".into(),
                ],
            }
        );
        assert_eq!(
            install_plan("claude", &empty_path).expect("claude native fallback"),
            InstallSpec {
                program: PathBuf::from("/bin/bash"),
                args: vec![
                    "-c".into(),
                    "curl -fsSL https://claude.ai/install.sh | bash".into(),
                ],
            }
        );
        assert_eq!(
            install_plan("codex", &tools_path).expect("codex with npm"),
            InstallSpec {
                program: npm_bin.clone(),
                args: vec!["install".into(), "-g".into(), "@openai/codex".into()],
            }
        );
        assert_eq!(
            install_plan("codex", &empty_path).unwrap_err().reason,
            "Missing"
        );
        assert_eq!(
            install_plan("grok", &empty_path).expect("grok"),
            InstallSpec {
                program: PathBuf::from("/bin/bash"),
                args: vec![
                    "-c".into(),
                    "curl -fsSL https://x.ai/cli/install.sh | bash".into(),
                ],
            }
        );
        assert_eq!(
            install_plan("agy", &empty_path).expect("agy"),
            InstallSpec {
                program: PathBuf::from("/bin/bash"),
                args: vec![
                    "-c".into(),
                    "curl -fsSL https://antigravity.google/cli/install.sh | bash".into(),
                ],
            }
        );
        assert_eq!(
            install_plan("boat", &empty_path).expect("boat"),
            InstallSpec {
                program: PathBuf::from("/bin/sh"),
                args: vec![
                    "-c".into(),
                    "curl -fsSL https://boat.dev/install | sh".into(),
                ],
            }
        );

        let brew_only_dir = TempDir::new("install-brew-only");
        let brew_only = brew_only_dir.path.join("brew");
        std::fs::write(&brew_only, "#!/bin/sh\nexit 0\n").expect("write brew");
        std::fs::set_permissions(&brew_only, std::fs::Permissions::from_mode(0o755))
            .expect("chmod brew");
        let brew_only_path = brew_only_dir.path.to_string_lossy().into_owned();
        assert_eq!(
            install_plan("codex", &brew_only_path).expect("codex brew fallback"),
            InstallSpec {
                program: brew_only,
                args: vec!["install".into(), "--cask".into(), "codex".into()],
            }
        );
    }

    #[tokio::test]
    async fn invalidate_path_clears_cached_path() {
        let host = Host::default();
        {
            let mut found = host.path.lock().await;
            found.path = Some("/stale/bin".to_owned());
            found.tried = Some(Instant::now());
        }
        invalidate_path(&host).await;
        let found = host.path.lock().await;
        assert!(found.path.is_none());
        assert!(found.tried.is_none());
    }

    #[tokio::test]
    async fn duplicate_command_id_is_rejected_and_stop_waits_for_completion() {
        let host = Host::default();
        let (guard, mut stop_rx) = register_command(&host, "job-1").expect("register first");
        assert!(register_command(&host, "job-1").is_err());

        let stopper = tokio::spawn({
            let done_rx = host
                .running
                .lock()
                .expect("lock")
                .get("job-1")
                .expect("entry")
                .done
                .clone();
            async move {
                let mut rx = done_rx;
                rx.wait_for(|&finished| finished).await.expect("done");
            }
        });

        let worker = async move {
            stop_rx.wait_for(|&stopped| stopped).await.expect("stopped");
            tokio::time::sleep(Duration::from_millis(40)).await;
            drop(guard);
        };

        let ((), ()) = tokio::join!(stop_command(&host, "job-1"), worker);
        stopper.await.expect("stopper");
        assert!(host.running.lock().expect("lock").is_empty());
        assert!(register_command(&host, "job-1").is_ok());
    }

    #[tokio::test]
    async fn reset_commands_stops_all_and_waits_for_completion() {
        let host = Host::default();
        let (guard_a, mut stop_a) = register_command(&host, "a").expect("register a");
        let (guard_b, mut stop_b) = register_command(&host, "b").expect("register b");

        let work_a = async move {
            stop_a.wait_for(|&stopped| stopped).await.expect("stop a");
            tokio::time::sleep(Duration::from_millis(30)).await;
            drop(guard_a);
        };
        let work_b = async move {
            stop_b.wait_for(|&stopped| stopped).await.expect("stop b");
            tokio::time::sleep(Duration::from_millis(50)).await;
            drop(guard_b);
        };

        let ((), (), ()) = tokio::join!(reset_commands(&host), work_a, work_b);
        assert!(host.running.lock().expect("lock").is_empty());
    }

    #[tokio::test]
    async fn piped_and_typed_bound_buffered_output() {
        let data = vec![b'a'; 200];
        let kept = Mutex::new(Vec::new());
        let mut lines = 0usize;
        piped(std::io::Cursor::new(data), &kept, 32, |_| {
            lines += 1;
        })
        .await;
        assert_eq!(lines, 1);
        assert_eq!(kept.into_inner().expect("kept").len(), 32);

        let tty_data = b"line one\nline two\nline three\n".to_vec();
        let kept_tty = Mutex::new(Vec::new());
        let mut seen = Vec::new();
        typed(std::io::Cursor::new(tty_data), &kept_tty, 12, |line| {
            seen.push(line.to_owned());
        })
        .await;
        assert_eq!(seen, vec!["line one", "line two", "line three"]);
        assert_eq!(kept_tty.into_inner().expect("kept").len(), 12);
    }

    #[tokio::test]
    async fn script_pty_descendants_are_terminated() {
        let dir = TempDir::new("pty");
        let pid_file = dir.path.join("grandchild.pid");
        let script = format!("sleep 30 & echo $! > '{}' ; wait", pid_file.display());
        let mut child = Command::new("/usr/bin/script")
            .args(["-q", "/dev/null", "/bin/sh", "-c", &script])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .process_group(0)
            .kill_on_drop(true)
            .spawn()
            .expect("spawn script");
        let root_pid = i32::try_from(child.id().expect("pid")).expect("i32 pid");

        let mut grandchild_pid = 0i32;
        let wait_deadline = Instant::now() + Duration::from_secs(3);
        while Instant::now() < wait_deadline {
            if let Ok(content) = std::fs::read_to_string(&pid_file) {
                if let Ok(parsed) = content.trim().parse::<i32>() {
                    if parsed > 0 {
                        grandchild_pid = parsed;
                        break;
                    }
                }
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        assert!(grandchild_pid > 0, "grandchild pid was not recorded");
        assert!(pid_alive(grandchild_pid), "grandchild should be alive");

        let pump = async { child.wait().await };
        tokio::pin!(pump);
        ended(root_pid, &mut pump).await;

        assert!(
            !pid_alive(grandchild_pid),
            "grandchild process {grandchild_pid} leaked after script termination"
        );
    }

    #[test]
    fn keychain_accessibility_uses_after_first_unlock_this_device_only() {
        let (key, value) = keychain_accessible_pair();
        assert_eq!(
            key.to_string(),
            unsafe { CFString::wrap_under_get_rule(kSecAttrAccessible) }.to_string()
        );
        let expected = unsafe {
            CFString::wrap_under_get_rule(kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly)
        }
        .into_CFType();
        assert_eq!(value, expected);
    }
}
