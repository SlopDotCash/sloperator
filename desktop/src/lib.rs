use std::collections::{HashMap, HashSet};
use std::os::unix::fs::PermissionsExt;
use std::path::{Component, Path, PathBuf};
use std::process::{ExitStatus, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, RunEvent, State, WindowEvent};
use tauri_plugin_notification::NotificationExt;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, Notify, OnceCell};

const SERVICE: &str = "cash.slop.sloperator";
const SUPPORT_DIR: &str = "Sloperator";
const MAIN_WINDOW: &str = "main";
const TRAY: &str = "main";
const PATH_MARK: &str = "__SLOPERATOR_PATH__";
const ITEM_NOT_FOUND: i32 = -25300;
const PATH_WAIT: Duration = Duration::from_secs(30);
const PATH_RETRY: Duration = Duration::from_secs(60);
const ANSWER_WAIT: u64 = 30;
const GRACE: Duration = Duration::from_secs(2);
const TTY_PAUSE: Duration = Duration::from_millis(250);
const TRAY_LINES: usize = 8;

#[derive(Default)]
struct Found {
    path: Option<String>,
    tried: Option<Instant>,
}

struct Running {
    pid: i32,
    stop: Arc<Notify>,
    tell: mpsc::UnboundedSender<Say>,
}

#[derive(Default)]
struct Host {
    path: tokio::sync::Mutex<Found>,
    http: OnceCell<reqwest::Client>,
    running: Mutex<HashMap<String, Running>>,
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

#[derive(Clone, Serialize)]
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

async fn login_shell_path() -> Option<String> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let script = format!("printf '{PATH_MARK}%s{PATH_MARK}' \"$PATH\"");
    let asked = Command::new(shell)
        .args(["-lic", &script])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .output();
    let output = tokio::time::timeout(PATH_WAIT, asked).await.ok()?.ok()?;
    let printed = String::from_utf8_lossy(&output.stdout).into_owned();
    let path = printed.split(PATH_MARK).nth(1)?;
    (!path.is_empty()).then(|| path.to_owned())
}

fn widened(found: &str) -> String {
    let near = [
        ".local/bin",
        ".bun/bin",
        ".ascii/bin",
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

fn runs(file: &Path) -> bool {
    std::fs::metadata(file)
        .is_ok_and(|kept| kept.is_file() && kept.permissions().mode() & 0o111 != 0)
}

fn located(program: &str, path: &str) -> Option<PathBuf> {
    if program.contains('/') {
        let file = PathBuf::from(program);
        return runs(&file).then_some(file);
    }
    path.split(':')
        .filter(|part| !part.is_empty())
        .map(|part| Path::new(part).join(program))
        .find(|file| runs(file))
}

fn signal(pid: i32, sent: libc::c_int) {
    if pid > 0 {
        unsafe {
            libc::killpg(pid, sent);
        }
    }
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

async fn piped<R: AsyncRead + Unpin>(source: R, kept: &Mutex<Vec<u8>>, mut each: impl FnMut(&str)) {
    let mut reader = BufReader::new(source);
    let mut line = Vec::new();
    while matches!(reader.read_until(b'\n', &mut line).await, Ok(read) if read > 0) {
        if let Ok(mut all) = kept.lock() {
            all.extend_from_slice(&line);
        }
        each(String::from_utf8_lossy(&line).trim_end_matches(['\n', '\r']));
        line.clear();
    }
}

async fn typed<R: AsyncRead + Unpin>(mut source: R, kept: &Mutex<Vec<u8>>, mut each: impl FnMut(&str)) {
    let mut chunk = [0u8; 4096];
    let mut line: Vec<u8> = Vec::new();
    let mut said = |line: &mut Vec<u8>| {
        let text = plain(line);
        line.clear();
        if text.is_empty() {
            return;
        }
        if let Ok(mut all) = kept.lock() {
            all.extend_from_slice(text.as_bytes());
            all.push(b'\n');
        }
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
    signal(pid, libc::SIGTERM);
    if tokio::time::timeout(GRACE, &mut *pump).await.is_ok() {
        return;
    }
    signal(pid, libc::SIGKILL);
    let _ = tokio::time::timeout(GRACE, pump).await;
}

async fn spawned(host: &Host, command: RunCommand, heard: &Channel<Heard>) -> Result<Ran, Failure> {
    let path = path_of(host).await;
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
    let mut child = process
        .spawn()
        .map_err(|error| failed(format!("{}: {error}", command.program)))?;
    let pid = child.id().and_then(|pid| i32::try_from(pid).ok()).unwrap_or(0);
    let mut stdin = child.stdin.take().ok_or_else(|| failed("stdin was not piped"))?;
    let stdout = child.stdout.take().ok_or_else(|| failed("stdout was not piped"))?;
    let stderr = child.stderr.take().ok_or_else(|| failed("stderr was not piped"))?;

    let stop = Arc::new(Notify::new());
    let (tell, mut told) = mpsc::unbounded_channel::<Say>();
    if let Ok(mut running) = host.running.lock() {
        running.insert(
            command.id.clone(),
            Running {
                pid,
                stop: stop.clone(),
                tell: tell.clone(),
            },
        );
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
    let waited: Mutex<HashSet<u64>> =
        Mutex::new(command.until.iter().flatten().copied().collect());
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
                tokio::join!(typed(stdout, &out, printed), piped(stderr, &err, complained));
            } else {
                tokio::join!(piped(stdout, &out, printed), piped(stderr, &err, complained));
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
            () = stop.notified() => End::Stopped,
            () = late => End::TimedOut,
        };
        match end {
            End::Exited(status) => status.map(|status| status.code().unwrap_or(-1)).map_err(failed),
            End::Answered => {
                let _ = tell.send(Say::Close);
                if tokio::time::timeout(Duration::from_secs(1), &mut pump).await.is_err() {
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
    if let Ok(mut running) = host.running.lock() {
        running.remove(&command.id);
    }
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

#[tauri::command]
fn host_stop(host: State<'_, Host>, id: String) {
    if let Ok(running) = host.running.lock() {
        if let Some(found) = running.get(&id) {
            found.stop.notify_one();
        }
    }
}

#[tauri::command]
fn host_say(host: State<'_, Host>, id: String, text: String) -> Result<(), Failure> {
    let running = host.running.lock().map_err(failed)?;
    let found = running
        .get(&id)
        .ok_or_else(|| failed("that command is not running"))?;
    found
        .tell
        .send(Say::Text(text.into_bytes()))
        .map_err(|_| failed("that command no longer listens"))
}

fn stop_all(host: &Host, sent: libc::c_int) {
    if let Ok(running) = host.running.lock() {
        for found in running.values() {
            signal(found.pid, sent);
        }
    }
}

#[tauri::command]
fn host_reset(host: State<'_, Host>) {
    if let Ok(running) = host.running.lock() {
        for found in running.values() {
            found.stop.notify_one();
        }
    }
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
    Ok(dir)
}

fn inside(app: &AppHandle, path: &str) -> Result<PathBuf, Failure> {
    let root = support(app)?;
    let asked = PathBuf::from(path);
    let straight = asked
        .components()
        .all(|part| matches!(part, Component::RootDir | Component::Normal(_)));
    if !straight || !asked.starts_with(&root) {
        return Err(failed(format!("{path} is outside {}", root.display())));
    }
    Ok(asked)
}

#[tauri::command]
async fn host_write(app: AppHandle, path: String, text: String) -> Result<(), Failure> {
    let file = inside(&app, &path)?;
    if let Some(folder) = file.parent() {
        tokio::fs::create_dir_all(folder).await.map_err(failed)?;
    }
    let mut draft = file.clone().into_os_string();
    draft.push(".part");
    tokio::fs::write(&draft, text.as_bytes())
        .await
        .map_err(failed)?;
    tokio::fs::set_permissions(&draft, std::fs::Permissions::from_mode(0o600))
        .await
        .map_err(failed)?;
    tokio::fs::rename(&draft, &file).await.map_err(failed)
}

#[tauri::command]
async fn host_read(app: AppHandle, path: String) -> Result<String, Failure> {
    match tokio::fs::read(inside(&app, &path)?).await {
        Ok(bytes) => Ok(String::from_utf8_lossy(&bytes).into_owned()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(error) => Err(failed(error)),
    }
}

#[tauri::command]
async fn host_remove(app: AppHandle, path: String) -> Result<(), Failure> {
    let file = inside(&app, &path)?;
    if file == support(&app)? {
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

#[tauri::command]
async fn host_request(app: AppHandle, host: State<'_, Host>, ask: Ask) -> Result<Answer, Failure> {
    let client = host
        .http
        .get_or_try_init(|| async {
            reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::limited(10))
                .connect_timeout(Duration::from_secs(20))
                .build()
        })
        .await
        .map_err(failed)?;
    let method = reqwest::Method::from_bytes(ask.method.as_bytes()).map_err(failed)?;
    let mut request = client
        .request(method, &ask.url)
        .timeout(Duration::from_secs(ask.timeout.unwrap_or(60)));
    for (name, value) in &ask.headers {
        request = request.header(name, value);
    }
    if let Some(file) = &ask.file {
        let bytes = tokio::fs::read(inside(&app, file)?).await.map_err(failed)?;
        request = request.body(bytes);
    } else if let Some(encoded) = &ask.base64 {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .map_err(failed)?;
        request = request.body(bytes);
    } else if let Some(body) = ask.body {
        request = request.body(body);
    }
    let unreachable = |error: reqwest::Error| Failure {
        reason: if error.is_connect() || error.is_timeout() {
            "Offline"
        } else {
            "Failed"
        },
        why: error.to_string(),
    };
    let response = request.send().await.map_err(unreachable)?;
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
    let bytes = response.bytes().await.map_err(unreachable)?;
    let body = if ask.binary {
        base64::engine::general_purpose::STANDARD.encode(&bytes)
    } else {
        String::from_utf8_lossy(&bytes).into_owned()
    };
    Ok(Answer {
        status,
        body,
        headers,
    })
}

#[tauri::command(async)]
fn host_keep(name: String, value: String) -> Result<(), Failure> {
    if value.is_empty() {
        return match security_framework::passwords::delete_generic_password(SERVICE, &name) {
            Err(error) if error.code() != ITEM_NOT_FOUND => Err(failed(error)),
            _ => Ok(()),
        };
    }
    security_framework::passwords::set_generic_password(SERVICE, &name, value.as_bytes())
        .map_err(failed)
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
        return Err(failed(format!(
            "{} links are not opened",
            parsed.scheme()
        )));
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
        menu = menu.item(
            &MenuItemBuilder::with_id(format!("needs-{index}"), line).build(app)?,
        );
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
                stop_all(&host, libc::SIGTERM);
                std::thread::sleep(Duration::from_millis(300));
                stop_all(&host, libc::SIGKILL);
            }
            _ => {}
        });
}
