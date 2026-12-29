use std::collections::{HashMap, HashSet, VecDeque};
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
use std::path::{Component, Path, PathBuf};
use std::process::{ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};
use tauri_plugin_notification::NotificationExt;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, watch, Notify, OnceCell};

#[cfg(target_os = "linux")]
#[path = "linux.rs"]
mod platform;
#[cfg(target_os = "macos")]
#[path = "macos.rs"]
mod platform;

const SERVICE: &str = "cash.slop.sloperator";
const SUPPORT_DIR: &str = "Sloperator";
const MAIN_WINDOW: &str = "main";
const TRAY: &str = "main";
const PATH_MARK: &str = "__SLOPERATOR_PATH__";
const PATH_WAIT_FAST: Duration = Duration::from_secs(5);
const PATH_WAIT_INTERACTIVE: Duration = Duration::from_secs(8);
const PATH_RETRY: Duration = Duration::from_secs(60);
const ANSWER_WAIT: u64 = 30;
const INSTALL_TIMEOUT: u64 = 300;
const PKEXEC: &str = "/usr/bin/pkexec";
const MIN_REQUEST_TIMEOUT_SECS: u64 = 1;
const DEFAULT_REQUEST_TIMEOUT_SECS: u64 = 60;
const MAX_REQUEST_TIMEOUT_SECS: u64 = 600;
const GRACE: Duration = Duration::from_secs(2);
const PIPE_DRAIN_GRACE: Duration = Duration::from_millis(500);
const PIPE_KILL_GRACE: Duration = Duration::from_millis(250);
const EARLY_STOP_TTL: Duration = Duration::from_secs(30);
const STOP_WAIT: Duration = Duration::from_secs(6);
const QUIT_FLUSH_TIMEOUT: Duration = STOP_WAIT.saturating_add(Duration::from_secs(2));
const TTY_PAUSE: Duration = Duration::from_millis(250);
const TRAY_LINES: usize = 8;
const MAX_READ_BYTES: u64 = 16 * 1024 * 1024;
const MAX_RESPONSE_BYTES: usize = 16 * 1024 * 1024;
const MAX_OUTPUT_BYTES: usize = 8 * 1024 * 1024;
const MAX_HEAD_OUTPUT_BYTES: usize = 1024 * 1024;
const MARKER_RESERVE_BYTES: usize = 72;
const HEAD_TAIL_MIN_LIMIT: usize = 256;
const MAX_SHELL_PATH_BYTES: usize = 64 * 1024;
const MAX_LINE_BYTES: usize = 1024 * 1024;
const MAX_REDIRECTS: usize = 10;

const ALLOWED_PROGRAMS: &[&str] = &["claude", "codex", "grok", "agy", "gh", "git", "boat"];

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

const ALLOWED_HOST_SUFFIXES: &[&str] = &[".actions.githubusercontent.com"];

static WRITE_SEQ: AtomicU64 = AtomicU64::new(0);
static INSTALL_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Default)]
struct Found {
    path: Option<String>,
    tried: Option<Instant>,
    inflight: Option<watch::Receiver<Option<Option<String>>>>,
    generation: u64,
}

struct Running {
    pid: i32,
    stop: watch::Sender<bool>,
    done: watch::Receiver<bool>,
    tell: Option<mpsc::UnboundedSender<Say>>,
}

#[derive(Default)]
struct Host {
    path: Arc<tokio::sync::Mutex<Found>>,
    http: OnceCell<reqwest::Client>,
    running: Mutex<HashMap<String, Running>>,
    early_stops: Mutex<HashMap<String, Instant>>,
    attention_lines: Mutex<Vec<String>>,
    quit: Quit,
}

#[derive(Default)]
struct Quit {
    requested: AtomicBool,
    ready: Notify,
}

impl Quit {
    fn begin(&self) -> bool {
        !self.requested.swap(true, Ordering::SeqCst)
    }

    fn confirm(&self) {
        if self.requested.load(Ordering::SeqCst) {
            self.ready.notify_one();
        }
    }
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
    fn include_pgid(&mut self, pgid: i32) {
        let our_pgid = unsafe { libc::getpgrp() };
        if pgid > 0 && pgid != our_pgid && !self.pgids.contains(&pgid) {
            self.pgids.push(pgid);
        }
    }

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
    #[serde(default)]
    id: Option<String>,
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

#[derive(Clone, Serialize)]
struct TrayNavigate {
    id: String,
    index: Option<usize>,
    line: Option<String>,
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

fn login_shell_command_for(shell: &str, interactive: bool) -> (String, Vec<String>) {
    let name = Path::new(shell)
        .file_name()
        .and_then(|part| part.to_str())
        .unwrap_or("");
    let posix_flag = if interactive { "-lic" } else { "-lc" };
    match name {
        "fish" => {
            let mut args = vec!["-l".to_owned()];
            if interactive {
                args.push("-i".to_owned());
            }
            args.push("-c".to_owned());
            args.push(format!(
                "printf '{PATH_MARK}%s{PATH_MARK}' (string join : -- $PATH)"
            ));
            (shell.to_owned(), args)
        }
        "zsh" | "bash" | "sh" | "dash" | "ksh" | "mksh" => (
            shell.to_owned(),
            vec![
                posix_flag.to_owned(),
                format!("printf '{PATH_MARK}%s{PATH_MARK}' \"$PATH\""),
            ],
        ),
        _ => (
            platform::FALLBACK_SHELL.to_owned(),
            vec![
                posix_flag.to_owned(),
                format!("printf '{PATH_MARK}%s{PATH_MARK}' \"$PATH\""),
            ],
        ),
    }
}

fn login_shell_command(shell: &str) -> (String, Vec<String>) {
    login_shell_command_for(shell, true)
}

struct GroupKillGuard {
    pid: i32,
}

impl GroupKillGuard {
    fn disarm(&mut self) {
        self.pid = 0;
    }
}

impl Drop for GroupKillGuard {
    fn drop(&mut self) {
        if self.pid > 0 {
            let tree = collect_group_tree(self.pid);
            signal_tree(&tree, libc::SIGKILL);
        }
    }
}

async fn ask_shell_path(program: &str, args: &[String], wait: Duration) -> Option<String> {
    let mut command = Command::new(program);
    platform::clean_env(&mut command);
    let mut child = command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .process_group(0)
        .kill_on_drop(true)
        .spawn()
        .ok()?;
    let pid = child
        .id()
        .and_then(|id| i32::try_from(id).ok())
        .unwrap_or(0);
    let mut guard = GroupKillGuard { pid };
    let stdout = child.stdout.take()?;
    let mut reader = Some(tokio::spawn(async move {
        let mut bytes = Vec::new();
        let _ = stdout
            .take(MAX_SHELL_PATH_BYTES as u64)
            .read_to_end(&mut bytes)
            .await;
        bytes
    }));
    let wait_fut = child.wait();
    tokio::pin!(wait_fut);
    let exited = tokio::time::timeout(wait, &mut wait_fut).await;
    let bytes = match exited {
        Ok(Ok(_)) => {
            let read = match reader.as_mut() {
                Some(handle) => tokio::time::timeout(PIPE_KILL_GRACE, handle).await,
                None => return None,
            };
            match read {
                Ok(Ok(bytes)) => {
                    guard.disarm();
                    bytes
                }
                Ok(Err(_)) => {
                    let tree = collect_group_tree(pid);
                    signal_tree(&tree, libc::SIGKILL);
                    guard.disarm();
                    return None;
                }
                Err(_) => {
                    let tree = collect_group_tree(pid);
                    signal_tree(&tree, libc::SIGKILL);
                    if let Some(handle) = reader.take() {
                        handle.abort();
                        let _ = handle.await;
                    }
                    guard.disarm();
                    return None;
                }
            }
        }
        Ok(Err(_)) | Err(_) => {
            ended(pid, &mut wait_fut).await;
            if let Some(handle) = reader.take() {
                handle.abort();
                let _ = handle.await;
            }
            guard.disarm();
            return None;
        }
    };
    let printed = String::from_utf8_lossy(&bytes).into_owned();
    let path = printed.split(PATH_MARK).nth(1)?;
    (!path.is_empty()).then(|| path.to_owned())
}

async fn login_shell_path() -> Option<String> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| platform::FALLBACK_SHELL.into());
    let (program, fast_args) = login_shell_command_for(&shell, false);
    if let Some(path) = ask_shell_path(&program, &fast_args, PATH_WAIT_FAST).await {
        return Some(path);
    }
    let (_, interactive_args) = login_shell_command(&shell);
    if let Some(path) = ask_shell_path(&program, &interactive_args, PATH_WAIT_INTERACTIVE).await {
        return Some(path);
    }
    if program != platform::FALLBACK_SHELL {
        let (fallback, fallback_fast) = login_shell_command_for(platform::FALLBACK_SHELL, false);
        if let Some(path) = ask_shell_path(&fallback, &fallback_fast, PATH_WAIT_FAST).await {
            return Some(path);
        }
        let (_, fallback_interactive) = login_shell_command(platform::FALLBACK_SHELL);
        return ask_shell_path(&fallback, &fallback_interactive, PATH_WAIT_INTERACTIVE).await;
    }
    None
}

fn widened(found: &str) -> String {
    let near = [
        ".local/bin",
        ".volta/bin",
        ".local/share/mise/shims",
        platform::PNPM_HOME,
        ".fnm/current/bin",
        ".nvm/current/bin",
        ".bun/bin",
        ".grok/bin",
        ".asdf/shims",
        ".cargo/bin",
        ".npm-global/bin",
    ]
    .into_iter()
    .chain(platform::NEAR_PATHS.iter().copied())
    .map(|part| home().join(part).to_string_lossy().into_owned());
    let far = platform::FAR_PATHS
        .iter()
        .copied()
        .chain(["/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"])
        .map(str::to_owned);
    let mut parts: Vec<String> = Vec::new();
    for part in found.split(':').map(str::to_owned).chain(near).chain(far) {
        if !part.is_empty() && !parts.contains(&part) && !platform::bundled(&part) {
            parts.push(part);
        }
    }
    parts.join(":")
}

async fn path_of(host: &Host) -> String {
    let mut rx = {
        let mut found = host.path.lock().await;
        if let Some(path) = &found.path {
            return path.clone();
        }
        if let Some(inflight) = &found.inflight {
            inflight.clone()
        } else if found
            .tried
            .is_some_and(|tried| tried.elapsed() < PATH_RETRY)
        {
            return widened(&std::env::var("PATH").unwrap_or_default());
        } else {
            let (tx, rx) = watch::channel(None);
            let generation = found.generation;
            found.inflight = Some(rx.clone());
            let shared = Arc::clone(&host.path);
            tokio::spawn(async move {
                let asked = login_shell_path().await.map(|raw| widened(&raw));
                {
                    let mut state = shared.lock().await;
                    if state.generation == generation {
                        state.tried = Some(Instant::now());
                        state.path = asked.clone();
                        state.inflight = None;
                    }
                }
                let _ = tx.send_replace(Some(asked));
            });
            rx
        }
    };
    if let Ok(done) = rx.wait_for(|value| value.is_some()).await {
        if let Some(Some(path)) = done.as_ref() {
            return path.clone();
        }
    }
    widened(&std::env::var("PATH").unwrap_or_default())
}

async fn invalidate_path(host: &Host) {
    let mut found = host.path.lock().await;
    found.generation = found.generation.wrapping_add(1);
    found.path = None;
    found.tried = None;
    found.inflight = None;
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

fn gh_fallback(path: &str) -> Result<InstallSpec, Failure> {
    if locate_tool("curl", path).is_none() && locate_tool("wget", path).is_none() {
        return Err(Failure {
            reason: "Missing",
            why: "Install curl or wget to download gh, or install it from https://cli.github.com and check again".into(),
        });
    }
    Ok(InstallSpec {
        program: "/bin/sh".into(),
        args: vec!["-c".into(), include_str!("gh-install.sh").into()],
    })
}

fn install_plan(program: &str, path: &str) -> Result<InstallSpec, Failure> {
    match program {
        "gh" => {
            if let Some(brew) = locate_tool("brew", path) {
                Ok(InstallSpec {
                    program: brew,
                    args: vec!["install".to_owned(), "gh".to_owned()],
                })
            } else {
                gh_fallback(path)
            }
        }
        "git" => {
            if let Some(brew) = locate_tool("brew", path) {
                Ok(InstallSpec {
                    program: brew,
                    args: vec!["install".to_owned(), "git".to_owned()],
                })
            } else {
                platform::git_fallback()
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
                    args: platform::CODEX_BREW_ARGS
                        .iter()
                        .map(|&arg| arg.to_owned())
                        .collect(),
                })
            } else {
                Err(Failure {
                    reason: "Missing",
                    why: platform::CODEX_MISSING.to_owned(),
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

fn is_allowed_azure_actions_host(lowered: &str) -> bool {
    lowered
        .strip_suffix(".blob.core.windows.net")
        .is_some_and(|prefix| {
            prefix
                .strip_prefix("productionresultssa")
                .is_some_and(|rest| !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_digit()))
        })
}

fn is_allowed_host(host: &str) -> bool {
    let lowered = host.to_ascii_lowercase();
    if ALLOWED_HOSTS.contains(&lowered.as_str()) {
        return true;
    }
    if is_allowed_azure_actions_host(&lowered) {
        return true;
    }
    ALLOWED_HOST_SUFFIXES.iter().any(|suffix| {
        lowered
            .strip_suffix(suffix)
            .is_some_and(valid_subdomain_prefix)
    })
}

fn request_timeout_secs(timeout: Option<u64>) -> u64 {
    timeout
        .unwrap_or(DEFAULT_REQUEST_TIMEOUT_SECS)
        .clamp(MIN_REQUEST_TIMEOUT_SECS, MAX_REQUEST_TIMEOUT_SECS)
}

fn is_blocked_env_key(key: &str) -> bool {
    let upper = key.to_ascii_uppercase();
    upper == "PATH"
        || upper.starts_with("DYLD_")
        || upper.starts_with("LD_")
        || upper == "IFS"
        || upper == "ENV"
        || upper == "BASH_ENV"
}

fn validate_command_env(
    env: &HashMap<String, String>,
    support: Option<&Path>,
) -> Result<(), Failure> {
    for (key, value) in env {
        if key == "BASH_ENV" && support.is_some_and(|root| inside_root(root, value).is_ok()) {
            continue;
        }
        if is_blocked_env_key(key) {
            return Err(failed(format!("environment variable {key} is not allowed")));
        }
    }
    Ok(())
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
        for child in platform::child_pids(pid) {
            if !seen.contains(&child) {
                stack.push((child, false));
            }
        }
    }
    ProcessTree { pids: order, pgids }
}

fn collect_group_tree(pid: i32) -> ProcessTree {
    let mut tree = collect_tree(pid);
    tree.include_pgid(pid);
    tree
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
    (rc == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM))
        && !platform::gone(pid)
}

fn pgid_alive(pgid: i32) -> bool {
    if pgid <= 0 {
        return false;
    }
    let rc = unsafe { libc::killpg(pgid, 0) };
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
            Some(']' | 'P' | 'X' | '^' | '_') => {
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
            Some(next) if ('\u{20}'..='\u{2f}').contains(&next) => {
                while letters.peek().is_some_and(|inner| ('\u{20}'..='\u{2f}').contains(inner)) {
                    letters.next();
                }
                if letters.peek().is_some_and(|inner| ('\u{30}'..='\u{7e}').contains(inner)) {
                    letters.next();
                }
            }
            _ => {}
        }
    }
    kept.trim().to_owned()
}

fn trim_trailing_partial_utf8(bytes: &[u8]) -> usize {
    let len = bytes.len();
    if len == 0 {
        return 0;
    }
    let check_from = len.saturating_sub(4);
    let mut idx = len;
    while idx > check_from {
        idx -= 1;
        let byte = bytes[idx];
        if (byte & 0xC0) != 0x80 {
            let expected = if byte < 0x80 {
                1
            } else if byte < 0xE0 {
                2
            } else if byte < 0xF0 {
                3
            } else {
                4
            };
            return if len - idx < expected { idx } else { len };
        }
    }
    len
}

fn skip_leading_utf8_continuations(bytes: &[u8]) -> usize {
    let mut idx = 0;
    while idx < bytes.len() && idx < 3 && (bytes[idx] & 0xC0) == 0x80 {
        idx += 1;
    }
    idx
}

struct BoundedBuffer {
    limit: usize,
    head_limit: usize,
    tail_limit: usize,
    buf: Vec<u8>,
    truncated: bool,
    head: Vec<u8>,
    tail: VecDeque<u8>,
    dropped: usize,
}

impl BoundedBuffer {
    fn new(limit: usize) -> Self {
        let (head_limit, tail_limit) = if limit >= HEAD_TAIL_MIN_LIMIT {
            let head = (limit / 8).min(MAX_HEAD_OUTPUT_BYTES);
            let tail = limit
                .saturating_sub(head)
                .saturating_sub(MARKER_RESERVE_BYTES);
            (head, tail)
        } else {
            (0, limit)
        };
        Self {
            limit,
            head_limit,
            tail_limit,
            buf: Vec::new(),
            truncated: false,
            head: Vec::new(),
            tail: VecDeque::new(),
            dropped: 0,
        }
    }

    fn push(&mut self, bytes: &[u8]) {
        if bytes.is_empty() || self.limit == 0 {
            return;
        }
        if !self.truncated {
            if self.buf.len().saturating_add(bytes.len()) <= self.limit {
                self.buf.extend_from_slice(bytes);
                return;
            }
            self.truncated = true;
            let existing = std::mem::take(&mut self.buf);
            if self.head_limit == 0 {
                self.push_tail(&existing);
                self.push_tail(bytes);
            } else {
                self.fill_head_then_tail(&existing);
                self.fill_head_then_tail(bytes);
            }
            return;
        }
        self.push_tail(bytes);
    }

    fn fill_head_then_tail(&mut self, bytes: &[u8]) {
        let remaining_head = self.head_limit.saturating_sub(self.head.len());
        let to_head = bytes.len().min(remaining_head);
        if to_head > 0 {
            self.head.extend_from_slice(&bytes[..to_head]);
        }
        if to_head < bytes.len() {
            self.push_tail(&bytes[to_head..]);
        }
    }

    fn push_tail(&mut self, bytes: &[u8]) {
        if self.tail_limit == 0 {
            self.dropped = self.dropped.saturating_add(bytes.len());
            return;
        }
        if bytes.len() >= self.tail_limit {
            let skip = bytes.len() - self.tail_limit;
            self.dropped = self
                .dropped
                .saturating_add(self.tail.len())
                .saturating_add(skip);
            self.tail.clear();
            self.tail.extend(&bytes[skip..]);
            return;
        }
        let overflow = self
            .tail
            .len()
            .saturating_add(bytes.len())
            .saturating_sub(self.tail_limit);
        if overflow > 0 {
            self.tail.drain(..overflow);
            self.dropped = self.dropped.saturating_add(overflow);
        }
        self.tail.extend(bytes);
    }

    fn into_bytes(mut self) -> Vec<u8> {
        if !self.truncated {
            return self.buf;
        }
        if self.head_limit == 0 {
            return Vec::from(self.tail);
        }
        let head_keep = if let Some(last_nl) = self.head.iter().rposition(|&b| b == b'\n') {
            last_nl + 1
        } else {
            trim_trailing_partial_utf8(&self.head)
        };
        if head_keep < self.head.len() {
            self.dropped = self.dropped.saturating_add(self.head.len() - head_keep);
            self.head.truncate(head_keep);
        }
        let tail_vec: Vec<u8> = self.tail.into();
        let tail_skip = match tail_vec.iter().position(|&b| b == b'\n') {
            Some(pos) if pos + 1 < tail_vec.len() => pos + 1,
            _ => skip_leading_utf8_continuations(&tail_vec),
        };
        if tail_skip > 0 {
            self.dropped = self.dropped.saturating_add(tail_skip);
        }
        let tail_slice = &tail_vec[tail_skip..];
        let prefix = if !self.head.is_empty() && !self.head.ends_with(b"\n") {
            "\n"
        } else {
            ""
        };
        let marker = format!(
            "{prefix}[... output truncated: {} bytes omitted ...]\n",
            self.dropped
        );
        let mut out = Vec::with_capacity(self.head.len() + marker.len() + tail_slice.len());
        out.extend_from_slice(&self.head);
        out.extend_from_slice(marker.as_bytes());
        out.extend_from_slice(tail_slice);
        out
    }
}

fn push_bounded(kept: &Mutex<BoundedBuffer>, bytes: &[u8]) {
    if let Ok(mut all) = kept.lock() {
        all.push(bytes);
    }
}

fn take_bounded_string(kept: &Mutex<BoundedBuffer>) -> String {
    let bytes = kept
        .lock()
        .map(|mut guard| std::mem::replace(&mut *guard, BoundedBuffer::new(0)).into_bytes())
        .unwrap_or_default();
    String::from_utf8_lossy(&bytes).into_owned()
}

async fn piped<R: AsyncRead + Unpin>(
    source: R,
    kept: &Mutex<BoundedBuffer>,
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
            push_bounded(kept, &line);
            each(String::from_utf8_lossy(&line).trim_end_matches(['\n', '\r']));
            line.clear();
        }
    }
    if !line.is_empty() {
        push_bounded(kept, &line);
        each(String::from_utf8_lossy(&line).trim_end_matches(['\n', '\r']));
    }
}

async fn typed<R: AsyncRead + Unpin>(
    mut source: R,
    kept: &Mutex<BoundedBuffer>,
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
        push_bounded(kept, text.as_bytes());
        push_bounded(kept, b"\n");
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

async fn join_optional(slot: &mut Option<tokio::task::JoinHandle<()>>) {
    if let Some(handle) = slot.as_mut() {
        let _ = handle.await;
        *slot = None;
    }
}

struct PipeTasks {
    out: Option<tokio::task::JoinHandle<()>>,
    err: Option<tokio::task::JoinHandle<()>>,
}

impl PipeTasks {
    fn new(out: tokio::task::JoinHandle<()>, err: tokio::task::JoinHandle<()>) -> Self {
        Self {
            out: Some(out),
            err: Some(err),
        }
    }

    async fn join_all(&mut self) {
        tokio::join!(join_optional(&mut self.out), join_optional(&mut self.err));
    }

    async fn drain_or_kill(&mut self, pid: i32, grace: Duration) {
        if tokio::time::timeout(grace, self.join_all()).await.is_ok() {
            return;
        }
        let mut tree = collect_group_tree(pid);
        signal_tree(&tree, libc::SIGTERM);
        if tokio::time::timeout(PIPE_KILL_GRACE, self.join_all())
            .await
            .is_ok()
        {
            return;
        }
        tree.extend(collect_group_tree(pid));
        signal_tree(&tree, libc::SIGKILL);
        if let Some(handle) = self.out.take() {
            handle.abort();
            let _ = handle.await;
        }
        if let Some(handle) = self.err.take() {
            handle.abort();
            let _ = handle.await;
        }
    }
}

impl Drop for PipeTasks {
    fn drop(&mut self) {
        if let Some(handle) = self.out.take() {
            handle.abort();
        }
        if let Some(handle) = self.err.take() {
            handle.abort();
        }
    }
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
    wait: &mut F,
) {
    let mut tree = collect_group_tree(pid);
    signal_tree(&tree, libc::SIGTERM);
    let deadline = Instant::now() + GRACE;
    let exited = tokio::time::timeout_at(deadline.into(), &mut *wait)
        .await
        .is_ok();
    let has_survivors = |tree: &ProcessTree| {
        pgid_alive(pid)
            || tree
                .pids
                .iter()
                .any(|&child| child != pid && pid_alive(child))
    };
    if exited {
        while Instant::now() < deadline && has_survivors(&tree) {
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }
    let still_alive = !exited || has_survivors(&tree);
    if still_alive {
        let seeds: Vec<i32> = std::iter::once(pid)
            .chain(tree.pids.iter().copied())
            .collect();
        for seed in seeds {
            tree.extend(collect_tree(seed));
        }
        tree.include_pgid(pid);
        signal_tree(&tree, libc::SIGKILL);
        if !exited {
            let _ = tokio::time::timeout(GRACE, wait).await;
        } else {
            let kill_deadline = Instant::now() + Duration::from_millis(500);
            while Instant::now() < kill_deadline && has_survivors(&tree) {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        }
    }
}

fn prune_early_stops(early_stops: &mut HashMap<String, Instant>, now: Instant) {
    early_stops.retain(|_, recorded| now.saturating_duration_since(*recorded) < EARLY_STOP_TTL);
}

fn register_command<'a>(
    host: &'a Host,
    id: &str,
) -> Result<(RunGuard<'a>, watch::Receiver<bool>), Failure> {
    let (stop_tx, stop_rx) = watch::channel(false);
    let (done_tx, done_rx) = watch::channel(false);
    let mut running = host.running.lock().map_err(failed)?;
    let mut early_stops = host.early_stops.lock().map_err(failed)?;
    prune_early_stops(&mut early_stops, Instant::now());
    if early_stops.remove(id).is_some() {
        return Err(Failure {
            reason: "Stopped",
            why: format!("command {id} was stopped"),
        });
    }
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

async fn prepare_command_cwd(support_root: &Path, cwd: &str) -> Result<PathBuf, Failure> {
    let root = support_root.to_path_buf();
    let asked = cwd.to_owned();
    tokio::task::spawn_blocking(move || {
        let canonical_root = std::fs::canonicalize(&root).map_err(failed)?;
        if let Ok(inside) = inside_root(&root, &asked) {
            create_private_dir_all_in(&canonical_root, &inside)?;
            return Ok(inside);
        }
        let meta =
            std::fs::metadata(&asked).map_err(|error| failed(format!("{asked}: {error}")))?;
        if !meta.is_dir() {
            return Err(failed(format!("{asked} is not a directory")));
        }
        Ok(PathBuf::from(asked))
    })
    .await
    .map_err(failed)?
}

async fn spawned(
    app: &AppHandle,
    host: &Host,
    command: RunCommand,
    heard: &Channel<Heard>,
) -> Result<Ran, Failure> {
    if !is_allowed_program(&command.program) {
        return Err(failed(format!(
            "{} is not an allowed program",
            command.program
        )));
    }
    let support = if command.env.contains_key("BASH_ENV") {
        Some(support_async(app.clone()).await?)
    } else {
        None
    };
    validate_command_env(&command.env, support.as_deref())?;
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
        let shell = command
            .env
            .get("SHELL")
            .cloned()
            .or_else(|| std::env::var("SHELL").ok());
        platform::pty_command(&program, &command.args, shell.as_deref())
    } else {
        let mut direct = Command::new(&program);
        direct.args(&command.args);
        direct
    };
    platform::clean_env(&mut process);
    process
        .envs(&command.env)
        .env("PATH", &path)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0)
        .kill_on_drop(true);
    if command.tty {
        process.env("TERM", "xterm-256color");
        if let Some(shell) = platform::PTY_SHELL {
            process.env("SHELL", shell);
        }
    }
    if let Some(cwd) = &command.cwd {
        let root = support_async(app.clone()).await?;
        let dir = prepare_command_cwd(&root, cwd).await?;
        process.current_dir(dir);
    }
    if *stop_rx.borrow() {
        return Err(Failure {
            reason: "Stopped",
            why: format!("{} was stopped", command.program),
        });
    }
    let (tell, mut told) = mpsc::unbounded_channel::<Say>();
    let mut child = process
        .spawn()
        .map_err(|error| failed(format!("{}: {error}", command.program)))?;
    let pid = child
        .id()
        .and_then(|pid| i32::try_from(pid).ok())
        .unwrap_or(0);
    if let Ok(mut running) = host.running.lock() {
        if let Some(entry) = running.get_mut(&command.id) {
            entry.pid = pid;
            entry.tell = Some(tell.clone());
        }
    }
    if *stop_rx.borrow() {
        let wait = child.wait();
        tokio::pin!(wait);
        ended(pid, &mut wait).await;
        return Err(Failure {
            reason: "Stopped",
            why: format!("{} was stopped", command.program),
        });
    }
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

    let out = Arc::new(Mutex::new(BoundedBuffer::new(MAX_OUTPUT_BYTES)));
    let err = Arc::new(Mutex::new(BoundedBuffer::new(MAX_OUTPUT_BYTES)));
    let answered = Arc::new(Notify::new());
    let waited: Arc<Mutex<HashSet<u64>>> = Arc::new(Mutex::new(
        command.until.iter().flatten().copied().collect(),
    ));
    let waits = command.until.is_some();

    let out_buf = Arc::clone(&out);
    let out_heard = heard.clone();
    let out_answered = Arc::clone(&answered);
    let out_waited = Arc::clone(&waited);
    let tty = command.tty;
    let out_task = tokio::spawn(async move {
        let printed = |line: &str| {
            let _ = out_heard.send(Heard::Line {
                text: line.to_owned(),
            });
            if !waits {
                return;
            }
            if let (Some(id), Ok(mut left)) = (answers(line), out_waited.lock()) {
                left.remove(&id);
                if left.is_empty() {
                    out_answered.notify_one();
                }
            }
        };
        if tty {
            typed(stdout, &out_buf, printed).await;
        } else {
            piped(stdout, &out_buf, printed).await;
        }
    });

    let err_buf = Arc::clone(&err);
    let err_heard = heard.clone();
    let mixed = command.mixed;
    let err_task = tokio::spawn(async move {
        piped(stderr, &err_buf, |line| {
            if mixed {
                let _ = err_heard.send(Heard::Line {
                    text: line.to_owned(),
                });
            }
        })
        .await;
    });

    let mut pipes = PipeTasks::new(out_task, err_task);
    let status = {
        let wait = child.wait();
        tokio::pin!(wait);
        let limit = command.timeout.or(waits.then_some(ANSWER_WAIT));
        let late = async {
            match limit {
                Some(seconds) => tokio::time::sleep(Duration::from_secs(seconds)).await,
                None => std::future::pending().await,
            }
        };
        let end = tokio::select! {
            status = &mut wait => End::Exited(status),
            () = answered.notified() => End::Answered,
            _ = stop_rx.wait_for(|&stopped| stopped) => End::Stopped,
            () = late => End::TimedOut,
        };
        match end {
            End::Exited(status) => {
                pipes.drain_or_kill(pid, PIPE_DRAIN_GRACE).await;
                status
                    .map(|status| status.code().unwrap_or(-1))
                    .map_err(failed)
            }
            End::Answered => {
                let _ = tell.send(Say::Close);
                if tokio::time::timeout(Duration::from_secs(1), &mut wait)
                    .await
                    .is_err()
                {
                    ended(pid, &mut wait).await;
                }
                pipes.drain_or_kill(pid, PIPE_DRAIN_GRACE).await;
                Ok(0)
            }
            End::Stopped => {
                ended(pid, &mut wait).await;
                pipes.drain_or_kill(pid, Duration::from_millis(100)).await;
                Err(Failure {
                    reason: "Stopped",
                    why: format!("{} was stopped", command.program),
                })
            }
            End::TimedOut => {
                ended(pid, &mut wait).await;
                pipes.drain_or_kill(pid, Duration::from_millis(100)).await;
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
    Ok(Ran {
        code: status?,
        out: take_bounded_string(&out),
        err: take_bounded_string(&err),
    })
}

async fn stop_command(host: &Host, id: &str) {
    let done = if let Ok(running) = host.running.lock() {
        if let Some(found) = running.get(id) {
            found.stop.send_replace(true);
            Some(found.done.clone())
        } else {
            if let Ok(mut early_stops) = host.early_stops.lock() {
                let now = Instant::now();
                prune_early_stops(&mut early_stops, now);
                early_stops.insert(id.to_owned(), now);
            }
            None
        }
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
                combined.extend(collect_group_tree(found.pid));
            }
        }
    }
    combined
}

#[tauri::command]
async fn host_run(
    app: AppHandle,
    host: State<'_, Host>,
    command: RunCommand,
    heard: Channel<Heard>,
) -> Result<(), Failure> {
    let last = match spawned(&app, &host, command, &heard).await {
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
    platform::clean_env(&mut process);
    if spec.program == Path::new(PKEXEC) {
        process
            .env_clear()
            .env("PATH", "/usr/sbin:/usr/bin:/sbin:/bin");
    } else {
        process
            .env("PATH", &path)
            .env("HOMEBREW_NO_AUTO_UPDATE", "1")
            .env("NONINTERACTIVE", "1");
    }
    process
        .args(&spec.args)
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
    if let Ok(mut running) = host.running.lock() {
        if let Some(entry) = running.get_mut(id) {
            entry.pid = pid;
        }
    }
    if *stop_rx.borrow() {
        let wait = child.wait();
        tokio::pin!(wait);
        ended(pid, &mut wait).await;
        return Err(Failure {
            reason: "Stopped",
            why: format!("install {program} was stopped"),
        });
    }
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| failed("stdout was not piped"))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| failed("stderr was not piped"))?;

    let out = Arc::new(Mutex::new(BoundedBuffer::new(MAX_OUTPUT_BYTES)));
    let err = Arc::new(Mutex::new(BoundedBuffer::new(MAX_OUTPUT_BYTES)));

    let out_buf = Arc::clone(&out);
    let out_event = on_event.clone();
    let out_task = tokio::spawn(async move {
        piped(stdout, &out_buf, |text| {
            let _ = out_event.send(Heard::Line {
                text: text.to_owned(),
            });
        })
        .await;
    });

    let err_buf = Arc::clone(&err);
    let err_event = on_event.clone();
    let err_task = tokio::spawn(async move {
        piped(stderr, &err_buf, |text| {
            let _ = err_event.send(Heard::Line {
                text: text.to_owned(),
            });
        })
        .await;
    });

    let mut pipes = PipeTasks::new(out_task, err_task);
    let status = {
        let wait = child.wait();
        tokio::pin!(wait);
        let late = tokio::time::sleep(Duration::from_secs(INSTALL_TIMEOUT));
        let end = tokio::select! {
            status = &mut wait => End::Exited(status),
            _ = stop_rx.wait_for(|&stopped| stopped) => End::Stopped,
            () = late => End::TimedOut,
        };
        match end {
            End::Exited(status) => {
                pipes.drain_or_kill(pid, PIPE_DRAIN_GRACE).await;
                status
                    .map(|status| status.code().unwrap_or(-1))
                    .map_err(failed)
            }
            End::Answered => {
                pipes.drain_or_kill(pid, PIPE_DRAIN_GRACE).await;
                Ok(0)
            }
            End::Stopped => {
                ended(pid, &mut wait).await;
                pipes.drain_or_kill(pid, Duration::from_millis(100)).await;
                Err(Failure {
                    reason: "Stopped",
                    why: format!("install {program} was stopped"),
                })
            }
            End::TimedOut => {
                ended(pid, &mut wait).await;
                pipes.drain_or_kill(pid, Duration::from_millis(100)).await;
                Err(Failure {
                    reason: "TimedOut",
                    why: format!("install {program} did not finish in {INSTALL_TIMEOUT} s"),
                })
            }
        }
    };
    let code = status?;
    #[cfg(target_os = "linux")]
    if spec.program == Path::new(PKEXEC) && code == 127 {
        return Err(platform::git_help(&spec.args[1]));
    }
    Ok(Ran {
        code,
        out: take_bounded_string(&out),
        err: take_bounded_string(&err),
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

fn create_private_dir_all_in(canonical_root: &Path, target: &Path) -> Result<(), Failure> {
    let relative = target.strip_prefix(canonical_root).map_err(|_| {
        failed(format!(
            "{} is outside {}",
            target.display(),
            canonical_root.display()
        ))
    })?;
    let mut current = canonical_root.to_path_buf();
    for part in relative.components() {
        current.push(part);
        match std::fs::DirBuilder::new().mode(0o700).create(&current) {
            Ok(()) => {
                let _ = std::fs::set_permissions(&current, std::fs::Permissions::from_mode(0o700));
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                let meta = std::fs::symlink_metadata(&current).map_err(failed)?;
                if meta.file_type().is_symlink() {
                    return Err(failed(format!("{} traverses a symlink", target.display())));
                }
                if !meta.is_dir() {
                    return Err(failed(format!("{} is not a directory", current.display())));
                }
            }
            Err(error) => return Err(failed(error)),
        }
    }
    Ok(())
}

fn support(app: &AppHandle) -> Result<PathBuf, Failure> {
    let data_dir = app.path().data_dir().map_err(failed)?;
    std::fs::create_dir_all(&data_dir).map_err(failed)?;
    let dir = data_dir.join(SUPPORT_DIR);
    match std::fs::DirBuilder::new().mode(0o700).create(&dir) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
        Err(error) => return Err(failed(error)),
    }
    let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700));
    std::fs::canonicalize(&dir).map_err(failed)
}

async fn support_async(app: AppHandle) -> Result<PathBuf, Failure> {
    tokio::task::spawn_blocking(move || support(&app))
        .await
        .map_err(failed)?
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

async fn write_file_in(root: &Path, path: &str, text: &str) -> Result<(), Failure> {
    let root_owned = root.to_path_buf();
    let path_owned = path.to_owned();
    let verified = tokio::task::spawn_blocking(move || {
        let canonical_root = std::fs::canonicalize(&root_owned).map_err(failed)?;
        let file = inside_root(&root_owned, &path_owned)?;
        if file == canonical_root {
            return Err(failed("cannot overwrite the support directory"));
        }
        let folder = file
            .parent()
            .ok_or_else(|| failed("path has no parent directory"))?;
        create_private_dir_all_in(&canonical_root, folder)?;
        inside_root(&canonical_root, &file.to_string_lossy())
    })
    .await
    .map_err(failed)??;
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
    if let Err(error) = opened.sync_data().await {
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
    let root_owned = root.to_path_buf();
    let path_owned = path.to_owned();
    let file = tokio::task::spawn_blocking(move || inside_root(&root_owned, &path_owned))
        .await
        .map_err(failed)??;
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
    let root = support_async(app).await?;
    write_file_in(&root, &path, &text).await
}

#[tauri::command]
async fn host_read(app: AppHandle, path: String) -> Result<String, Failure> {
    let root = support_async(app).await?;
    match read_bytes_in(&root, &path, MAX_READ_BYTES, true).await? {
        Some(bytes) => Ok(String::from_utf8_lossy(&bytes).into_owned()),
        None => Ok(String::new()),
    }
}

#[tauri::command]
async fn host_remove(app: AppHandle, path: String) -> Result<(), Failure> {
    let root = support_async(app).await?;
    let root_for_check = root.clone();
    let path_for_check = path.clone();
    let file = tokio::task::spawn_blocking(move || inside_root(&root_for_check, &path_for_check))
        .await
        .map_err(failed)??;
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

const ENVIRONMENT_NAMES: &[&str] = &["HOME", "SSH_CONNECTION", "BASH_ENV"];

fn environment_of(names: &[String]) -> HashMap<String, String> {
    names
        .iter()
        .filter(|name| ENVIRONMENT_NAMES.contains(&name.as_str()))
        .filter_map(|name| {
            let value = std::env::var(name).ok()?;
            (!value.is_empty()).then(|| (name.clone(), value))
        })
        .collect()
}

#[tauri::command]
fn host_platform() -> &'static str {
    std::env::consts::OS
}

#[tauri::command]
fn host_environment(names: Vec<String>) -> HashMap<String, String> {
    environment_of(&names)
}

#[tauri::command]
async fn host_list(app: AppHandle, path: String) -> Result<Vec<String>, Failure> {
    let root = support_async(app).await?;
    let target = tokio::task::spawn_blocking(move || inside_root(&root, &path))
        .await
        .map_err(failed)??;
    let mut names = Vec::new();
    let mut entries = match tokio::fs::read_dir(target).await {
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

async fn perform_request(app: AppHandle, host: &Host, ask: Ask) -> Result<Answer, Failure> {
    let url = validate_request_url(&ask.url)?;
    let client = host
        .http
        .get_or_try_init(|| async { build_http_client() })
        .await
        .map_err(failed)?;
    let method = reqwest::Method::from_bytes(ask.method.as_bytes()).map_err(failed)?;
    let body_bytes: Option<Vec<u8>> = if let Some(file) = &ask.file {
        let root = support_async(app).await?;
        let bytes = read_bytes_in(&root, file, MAX_READ_BYTES, false)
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
    let timeout = Duration::from_secs(request_timeout_secs(ask.timeout));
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

#[tauri::command]
async fn host_request(app: AppHandle, host: State<'_, Host>, ask: Ask) -> Result<Answer, Failure> {
    if let Some(id) = ask.id.clone().filter(|value| !value.is_empty()) {
        let (_guard, mut stop_rx) = register_command(&host, &id)?;
        tokio::select! {
            result = perform_request(app, &host, ask) => result,
            _ = stop_rx.wait_for(|&stopped| stopped) => Err(Failure {
                reason: "Stopped",
                why: "request was stopped".to_owned(),
            }),
        }
    } else {
        perform_request(app, &host, ask).await
    }
}

#[tauri::command]
async fn host_keep(name: String, value: String) -> Result<(), Failure> {
    tokio::task::spawn_blocking(move || {
        if value.is_empty() {
            return platform::forget_secret(SERVICE, &name);
        }
        platform::keep_secret(SERVICE, &name, value.as_bytes())
    })
    .await
    .map_err(failed)?
}

#[tauri::command]
async fn host_recall(name: String) -> Result<String, Failure> {
    tokio::task::spawn_blocking(move || platform::recall_secret(SERVICE, &name))
        .await
        .map_err(failed)?
}

#[tauri::command]
async fn host_open(url: String) -> Result<(), Failure> {
    let parsed = tauri::Url::parse(&url).map_err(failed)?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(failed(format!("{} links are not opened", parsed.scheme())));
    }
    let target = parsed.as_str().to_owned();
    tokio::task::spawn_blocking(move || platform::open_url(&target))
        .await
        .map_err(failed)?
}

#[tauri::command]
async fn host_support(app: AppHandle) -> Result<String, Failure> {
    Ok(support_async(app).await?.to_string_lossy().into_owned())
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

fn dispatch_webview_event<T: Serialize>(app: &AppHandle, event_name: &str, payload: &T) {
    let _ = app.emit(event_name, payload);
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        if let (Ok(name_json), Ok(detail_json)) = (
            serde_json::to_string(event_name),
            serde_json::to_string(payload),
        ) {
            let script = format!(
                "window.dispatchEvent(new CustomEvent({name_json}, {{ detail: {detail_json} }}));"
            );
            let _ = window.eval(&script);
        }
    }
}

#[tauri::command]
fn host_quit_ready(host: State<'_, Host>) {
    host.quit.confirm();
}

fn request_quit(app: &AppHandle) {
    if !app.state::<Host>().quit.begin() {
        return;
    }
    dispatch_webview_event(app, "sloperator:quit", &serde_json::json!({}));
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let host = handle.state::<Host>();
        if handle.get_webview_window(MAIN_WINDOW).is_some() {
            let _ = tokio::time::timeout(QUIT_FLUSH_TIMEOUT, host.quit.ready.notified()).await;
        }
        reset_commands(&host).await;
        handle.exit(0);
    });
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
fn host_attention(
    app: AppHandle,
    host: State<'_, Host>,
    lines: Vec<String>,
) -> Result<(), Failure> {
    if let Ok(mut saved) = host.attention_lines.lock() {
        *saved = lines.clone();
    }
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
    platform::tray_icon(TrayIconBuilder::with_id(TRAY))
        .tooltip("Sloperator")
        .menu(&tray_menu(app, &[])?)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "quit" => request_quit(app),
            id if id.starts_with("needs-") => {
                show_main(app);
                let index = id
                    .strip_prefix("needs-")
                    .and_then(|s| s.parse::<usize>().ok());
                let line = index.and_then(|i| {
                    app.state::<Host>()
                        .attention_lines
                        .lock()
                        .ok()?
                        .get(i)
                        .cloned()
                });
                let payload = TrayNavigate {
                    id: id.to_owned(),
                    index,
                    line,
                };
                dispatch_webview_event(app, "sloperator:tray-navigate", &payload);
            }
            _ => show_main(app),
        })
        .build(app)?;
    Ok(())
}

pub fn run() {
    platform::prepare_process();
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
            host_environment,
            host_platform,
            host_request,
            host_keep,
            host_recall,
            host_open,
            host_support,
            host_notify,
            host_attention,
            host_quit_ready
        ])
        .on_menu_event(|app, event| {
            if event.id() == "quit" {
                request_quit(app);
            }
        })
        .setup(|app| {
            platform::app_menu(app.handle())?;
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
                    if platform::tray_shown() {
                        let _ = window.hide();
                    } else {
                        request_quit(window.app_handle());
                    }
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Sloperator failed to start")
        .run(|app, event| match event {
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => show_main(app),
            RunEvent::ExitRequested {
                code: None, api, ..
            } => {
                api.prevent_exit();
                request_quit(app);
            }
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

    #[test]
    fn every_handled_host_command_is_declared_and_allowed() {
        let source = include_str!("lib.rs");
        let start =
            source.find("generate_handler![").expect("handler list") + "generate_handler![".len();
        let handled: Vec<&str> = source
            [start..start + source[start..].find(']').expect("handler list end")]
            .split(',')
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .collect();
        let declared = include_str!("../build.rs");
        let allowed = include_str!("../capabilities/main.json");
        for name in &handled {
            assert!(
                declared.contains(&format!("\"{name}\"")),
                "{name} is handled but not declared in build.rs"
            );
            assert!(
                allowed.contains(&format!("\"allow-{}\"", name.replace('_', "-"))),
                "{name} is handled but not allowed in capabilities/main.json"
            );
        }
    }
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
        assert!(!is_allowed_program("ssh"));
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
            "https://productionresultssa199.blob.core.windows.net/actions-results/2",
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
            "https://attacker.blob.core.windows.net/secret",
            "https://productionresultssa0.evil.blob.core.windows.net/secret",
            "https://productionresultssa-evil.blob.core.windows.net/secret",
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
        let dir_meta =
            std::fs::metadata(target.parent().expect("parent")).expect("stat parent dir");
        assert_eq!(dir_meta.permissions().mode() & 0o777, 0o700);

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
    fn environment_stays_within_its_allowlist() {
        let names = vec![
            "HOME".to_owned(),
            "PATH".to_owned(),
            "AWS_SECRET_ACCESS_KEY".to_owned(),
        ];
        let seen = environment_of(&names);
        assert!(seen.keys().all(|name| name == "HOME"));
    }

    #[test]
    fn plain_strips_ansi_and_control_characters() {
        assert_eq!(plain(b"\x1b[32mhello\x1b[0m world\r\n"), "hello world");
        assert_eq!(
            plain(b"\x1b]0;window title\x07\x1b]8;;https://slop.cash\x1b\\open\x1b]8;;\x1b\\"),
            "open"
        );
        assert_eq!(plain(b"  a\tb\x01c  "), "a\tbc");
        assert_eq!(plain(b"\x1b(Bhello"), "hello");
        assert_eq!(plain(b"\x1b#8hello"), "hello");
        assert_eq!(plain(b"\x1bPz$rg\x1b\\hello"), "hello");
        assert_eq!(plain(b"\x1b_Gi=1;abc\x1b\\hello"), "hello");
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

        let (zsh_fast_bin, zsh_fast_args) = login_shell_command_for("/bin/zsh", false);
        assert_eq!(zsh_fast_bin, "/bin/zsh");
        assert_eq!(zsh_fast_args[0], "-lc");

        let (fish_fast_bin, fish_fast_args) =
            login_shell_command_for("/opt/homebrew/bin/fish", false);
        assert_eq!(fish_fast_bin, "/opt/homebrew/bin/fish");
        assert!(!fish_fast_args.iter().any(|arg| arg == "-i"));

        let (tcsh_bin, _) = login_shell_command("/bin/tcsh");
        assert_eq!(tcsh_bin, platform::FALLBACK_SHELL);

        let (csh_bin, _) = login_shell_command("/bin/csh");
        assert_eq!(csh_bin, platform::FALLBACK_SHELL);

        let path = widened("/custom/bin");
        assert!(path.contains(".local/bin"));
        assert!(path.contains(".volta/bin"));
        assert!(path.contains(".local/share/mise/shims"));
        for near in platform::NEAR_PATHS {
            assert!(path.contains(near));
        }
        assert!(path.contains(".fnm/current/bin"));
        assert!(path.contains(".nvm/current/bin"));
        assert!(path.contains(".asdf/shims"));
        assert!(path.contains(".grok/bin"));
        assert!(!path.contains(".ascii/bin"));
    }

    #[test]
    fn gh_download_rejects_an_invalid_checksum_before_replacing_the_executable() {
        let home = TempDir::new("gh-download");
        let bin = home.path.join(".local/bin");
        std::fs::create_dir_all(&bin).expect("bin");
        let target = bin.join("gh");
        std::fs::write(&target, "original").expect("existing file");
        let curl = bin.join("curl");
        std::fs::write(
            &curl,
            r#"#!/bin/sh
case "$*" in
  */latest) echo https://github.com/cli/cli/releases/tag/v2.0.0 ;;
  *checksums.txt) echo "invalid" ;;
  *) echo "not a release" ;;
esac
"#,
        )
        .expect("release boundary");
        std::fs::set_permissions(&curl, std::fs::Permissions::from_mode(0o755)).expect("chmod");
        let plan = install_plan("gh", &bin.to_string_lossy()).expect("unprivileged installer");
        assert_eq!(plan.program, Path::new("/bin/sh"));
        let result = std::process::Command::new(&plan.program)
            .args(plan.args)
            .env_clear()
            .env("HOME", &home.path)
            .env("PATH", format!("{}:/usr/bin:/bin", bin.display()))
            .output()
            .expect("gh installer");
        assert!(!result.status.success());
        assert!(String::from_utf8_lossy(&result.stderr).contains("checksum"));
        assert_eq!(
            std::fs::read_to_string(target).expect("previous gh"),
            "original"
        );
        assert_eq!(std::fs::read_dir(bin).expect("bin").count(), 2);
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
        assert_eq!(install_plan("gh", &empty_path), gh_fallback(&empty_path));
        assert_eq!(
            install_plan("git", &tools_path).expect("git with brew"),
            InstallSpec {
                program: brew_bin.clone(),
                args: vec!["install".into(), "git".into()],
            }
        );
        assert_eq!(install_plan("git", &empty_path), platform::git_fallback());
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
                args: platform::CODEX_BREW_ARGS
                    .iter()
                    .map(|&arg| arg.to_owned())
                    .collect(),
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
    async fn quit_waits_for_one_flush_and_keeps_a_fast_reply() {
        let quit = Quit::default();
        quit.confirm();
        assert!(quit.begin());
        assert!(!quit.begin());
        assert!(tokio::time::timeout(Duration::ZERO, quit.ready.notified())
            .await
            .is_err());
        quit.confirm();
        assert!(tokio::time::timeout(Duration::ZERO, quit.ready.notified())
            .await
            .is_ok());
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
        let kept = Mutex::new(BoundedBuffer::new(32));
        let mut lines = 0usize;
        piped(std::io::Cursor::new(data), &kept, |_| {
            lines += 1;
        })
        .await;
        assert_eq!(lines, 1);
        assert_eq!(kept.into_inner().expect("kept").into_bytes().len(), 32);

        let tty_data = b"line one\nline two\nline three\n".to_vec();
        let kept_tty = Mutex::new(BoundedBuffer::new(12));
        let mut seen = Vec::new();
        typed(std::io::Cursor::new(tty_data), &kept_tty, |line| {
            seen.push(line.to_owned());
        })
        .await;
        assert_eq!(seen, vec!["line one", "line two", "line three"]);
        assert_eq!(kept_tty.into_inner().expect("kept").into_bytes().len(), 12);
    }

    #[test]
    fn bounded_buffer_preserves_head_marker_and_tail_on_clean_boundaries() {
        let limit = 1024;
        let mut buffer = BoundedBuffer::new(limit);
        let init_line =
            "{\"type\":\"system\",\"subtype\":\"init\",\"model\":\"claude-opus-4-6\"}\n";
        buffer.push(init_line.as_bytes());
        for i in 0..80 {
            let line = format!(
                "{{\"type\":\"assistant\",\"seq\":{i},\"text\":\"verbose stream line payload padding 🦀\"}}\n"
            );
            buffer.push(line.as_bytes());
        }
        let rate_line =
            "{\"type\":\"rate_limit_event\",\"rate_limit_info\":{\"status\":\"allowed\"}}\n";
        let result_line =
            "{\"type\":\"result\",\"result\":\"{\\\"verdict\\\":\\\"approve\\\"}\"}\n";
        buffer.push(rate_line.as_bytes());
        buffer.push(result_line.as_bytes());

        let bytes = buffer.into_bytes();
        assert!(
            bytes.len() <= limit,
            "expected output len {} <= limit {limit}",
            bytes.len()
        );
        let text = String::from_utf8(bytes).expect("valid utf-8 without broken multibyte chars");
        assert!(text.starts_with(init_line), "head init line lost: {text}");
        assert!(
            text.contains("[... output truncated:") && text.contains("bytes omitted ...]"),
            "missing truncation marker: {text}"
        );
        assert!(
            text.contains(rate_line),
            "trailing rate_limit_event lost: {text}"
        );
        assert!(
            text.ends_with(result_line),
            "trailing result verdict lost: {text}"
        );
        for line in text.lines() {
            if !line.starts_with("[... output truncated:") {
                assert!(
                    serde_json::from_str::<serde_json::Value>(line).is_ok(),
                    "line was split mid-JSON: {line}"
                );
            }
        }
    }

    #[test]
    fn bounded_buffer_handles_single_line_multibyte_utf8_cleanly() {
        let limit = 520;
        let mut buffer = BoundedBuffer::new(limit);
        let payload = "🦀".repeat(300);
        buffer.push(payload.as_bytes());
        let bytes = buffer.into_bytes();
        assert!(bytes.len() <= limit);
        let text = String::from_utf8(bytes).expect("valid utf-8");
        assert!(text.starts_with("🦀"));
        assert!(text.contains("[... output truncated:"));
        assert!(text.ends_with("🦀"));
    }

    #[tokio::test]
    async fn grandchild_holding_pipes_does_not_hang_child_exit() {
        let dir = TempDir::new("grandchild-pipe");
        let pid_file = dir.path.join("grandchild.pid");
        let script = format!(
            "sleep 30 & echo $! > '{}'; echo 'main-finished'; exit 0",
            pid_file.display()
        );
        let mut child = Command::new("/bin/sh")
            .args(["-c", &script])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .process_group(0)
            .kill_on_drop(true)
            .spawn()
            .expect("spawn child");
        let pid = i32::try_from(child.id().expect("child pid")).expect("i32 pid");
        let stdout = child.stdout.take().expect("stdout");
        let stderr = child.stderr.take().expect("stderr");

        let out = Arc::new(Mutex::new(BoundedBuffer::new(MAX_OUTPUT_BYTES)));
        let err = Arc::new(Mutex::new(BoundedBuffer::new(MAX_OUTPUT_BYTES)));
        let out_buf = Arc::clone(&out);
        let err_buf = Arc::clone(&err);
        let out_task = tokio::spawn(async move {
            piped(stdout, &out_buf, |_| {}).await;
        });
        let err_task = tokio::spawn(async move {
            piped(stderr, &err_buf, |_| {}).await;
        });
        let mut pipes = PipeTasks::new(out_task, err_task);

        let started = Instant::now();
        let status = tokio::time::timeout(Duration::from_secs(5), child.wait())
            .await
            .expect("child should exit promptly")
            .expect("wait status");
        assert_eq!(status.code(), Some(0));

        pipes.drain_or_kill(pid, PIPE_DRAIN_GRACE).await;
        assert!(
            started.elapsed() < Duration::from_secs(3),
            "pipe drain took too long: {:?}",
            started.elapsed()
        );

        let output = take_bounded_string(&out);
        assert!(
            output.contains("main-finished"),
            "expected captured output before exit, got: {output:?}"
        );

        let grandchild_pid: i32 = std::fs::read_to_string(&pid_file)
            .expect("read grandchild pid")
            .trim()
            .parse()
            .expect("parse grandchild pid");
        let exit_deadline = Instant::now() + Duration::from_secs(1);
        while pid_alive(grandchild_pid) && Instant::now() < exit_deadline {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        assert!(
            !pid_alive(grandchild_pid),
            "grandchild {grandchild_pid} should be terminated after pipe drain grace"
        );
    }

    #[tokio::test]
    async fn early_stop_tombstone_prevents_subsequent_registration_once() {
        let host = Host::default();
        stop_command(&host, "raced-job").await;

        let err = match register_command(&host, "raced-job") {
            Ok(_) => panic!("expected early-stopped command to fail registration"),
            Err(err) => err,
        };
        assert_eq!(err.reason, "Stopped");
        assert!(host.running.lock().expect("lock").is_empty());

        let (guard, _rx) =
            register_command(&host, "raced-job").expect("tombstone consumed on first check");
        drop(guard);

        {
            let mut tombstones = host.early_stops.lock().expect("lock");
            tombstones.insert(
                "expired-job".to_owned(),
                Instant::now() - EARLY_STOP_TTL - Duration::from_secs(1),
            );
        }
        let (guard2, _rx2) =
            register_command(&host, "expired-job").expect("expired tombstone ignored");
        drop(guard2);
    }

    #[test]
    fn command_env_guard_blocks_path_and_loader_overrides() {
        let mut ok_env = HashMap::new();
        ok_env.insert("GIT_TERMINAL_PROMPT".to_owned(), "0".to_owned());
        ok_env.insert("BOAT_NO_UPDATE".to_owned(), "1".to_owned());
        ok_env.insert("CLAUDE_CONFIG_DIR".to_owned(), "/tmp/claude".to_owned());
        assert!(validate_command_env(&ok_env, None).is_ok());

        for forbidden in [
            "PATH",
            "path",
            "Path",
            "DYLD_INSERT_LIBRARIES",
            "dyld_library_path",
            "LD_PRELOAD",
            "LD_LIBRARY_PATH",
            "IFS",
            "ENV",
            "BASH_ENV",
        ] {
            let mut bad = HashMap::new();
            bad.insert(forbidden.to_owned(), "/tmp/evil".to_owned());
            assert!(
                validate_command_env(&bad, None).is_err(),
                "expected env guard to block {forbidden}"
            );
        }

        let support = TempDir::new("bash-env");
        let script = support.path.join("tools.sh");
        std::fs::write(&script, "").expect("write");
        let mut inside = HashMap::new();
        inside.insert("BASH_ENV".to_owned(), script.to_string_lossy().into_owned());
        assert!(validate_command_env(&inside, Some(&support.path)).is_ok());
        assert!(validate_command_env(&inside, None).is_err());
        let mut outside = HashMap::new();
        outside.insert("BASH_ENV".to_owned(), "/tmp/evil".to_owned());
        assert!(validate_command_env(&outside, Some(&support.path)).is_err());
        let mut lower = HashMap::new();
        lower.insert("bash_env".to_owned(), script.to_string_lossy().into_owned());
        assert!(validate_command_env(&lower, Some(&support.path)).is_err());
    }

    #[tokio::test]
    async fn prepare_command_cwd_restricts_creation_to_support() {
        let base = TempDir::new("cwd-guard");
        let support_root = base.path.join("support");
        let existing_outside = base.path.join("existing-repo");
        let missing_outside = base.path.join("missing-outside");
        std::fs::create_dir_all(&support_root).expect("create support");
        std::fs::create_dir_all(&existing_outside).expect("create outside");

        let inside_new = support_root.join("accounts/claude-1");
        let prepared_inside = prepare_command_cwd(&support_root, &inside_new.to_string_lossy())
            .await
            .expect("create dir inside support");
        assert!(prepared_inside.is_dir());
        let mode = std::fs::metadata(&prepared_inside)
            .expect("stat inside dir")
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(mode, 0o700);

        let prepared_outside =
            prepare_command_cwd(&support_root, &existing_outside.to_string_lossy())
                .await
                .expect("existing outside dir allowed");
        assert_eq!(prepared_outside, existing_outside);

        assert!(
            prepare_command_cwd(&support_root, &missing_outside.to_string_lossy())
                .await
                .is_err()
        );
        assert!(!missing_outside.exists());
    }

    #[test]
    fn request_timeout_clamps_minimum_and_maximum() {
        assert_eq!(request_timeout_secs(Some(0)), 1);
        assert_eq!(request_timeout_secs(Some(1)), 1);
        assert_eq!(request_timeout_secs(None), 60);
        assert_eq!(request_timeout_secs(Some(120)), 120);
        assert_eq!(request_timeout_secs(Some(9999)), 600);
    }

    #[tokio::test]
    async fn ask_shell_path_kills_process_group_on_timeout() {
        let dir = TempDir::new("shell-timeout");
        let pid_file = dir.path.join("child.pid");
        let script = format!("sleep 30 & echo $! > '{}'; wait", pid_file.display());
        let args = vec!["-c".to_owned(), script];
        let result = ask_shell_path("/bin/sh", &args, Duration::from_millis(250)).await;
        assert_eq!(result, None);

        if let Ok(content) = std::fs::read_to_string(&pid_file) {
            if let Ok(grandchild_pid) = content.trim().parse::<i32>() {
                assert!(
                    !pid_alive(grandchild_pid),
                    "shell child {grandchild_pid} leaked after ask_shell_path timeout"
                );
            }
        }
    }

    #[tokio::test]
    async fn script_pty_descendants_are_terminated() {
        let dir = TempDir::new("pty");
        let pid_file = dir.path.join("grandchild.pid");
        let script = format!("sleep 30 & echo $! > '{}' ; wait", pid_file.display());
        let mut child =
            platform::pty_command(Path::new("/bin/sh"), &["-c".to_owned(), script], None)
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
}
