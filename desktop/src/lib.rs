use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, RunEvent, State, WindowEvent};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::OnceCell;

const SERVICE: &str = "cash.slop.sloperator";
const SUPPORT_DIR: &str = "Sloperator";
const MAIN_WINDOW: &str = "main";
const PATH_MARK: &str = "__SLOPERATOR_PATH__";
const ITEM_NOT_FOUND: i32 = -25300;

#[derive(Default)]
struct Host {
    path: OnceCell<String>,
    http: OnceCell<reqwest::Client>,
}

#[derive(Deserialize)]
struct RunCommand {
    program: String,
    #[serde(default)]
    args: Vec<String>,
    #[serde(default)]
    env: HashMap<String, String>,
    cwd: Option<String>,
    input: Option<String>,
}

#[derive(Serialize)]
struct Ran {
    code: i32,
    out: String,
    err: String,
}

#[derive(Deserialize)]
struct Ask {
    method: String,
    url: String,
    #[serde(default)]
    headers: HashMap<String, String>,
    body: Option<String>,
}

#[derive(Serialize)]
struct Answer {
    status: u16,
    body: String,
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
    let output = tokio::time::timeout(Duration::from_secs(10), asked)
        .await
        .ok()?
        .ok()?;
    let printed = String::from_utf8_lossy(&output.stdout).into_owned();
    let path = printed.split(PATH_MARK).nth(1)?;
    (!path.is_empty()).then(|| path.to_owned())
}

async fn resolve_path() -> String {
    let inherited = std::env::var("PATH").unwrap_or_default();
    let found = login_shell_path().await.unwrap_or(inherited);
    let extra = [
        home().join(".local/bin").to_string_lossy().into_owned(),
        "/opt/homebrew/bin".to_owned(),
        "/usr/local/bin".to_owned(),
        "/usr/bin".to_owned(),
        "/bin".to_owned(),
        "/usr/sbin".to_owned(),
        "/sbin".to_owned(),
    ];
    let mut parts: Vec<String> = Vec::new();
    for part in found.split(':').map(str::to_owned).chain(extra) {
        if !part.is_empty() && !parts.contains(&part) {
            parts.push(part);
        }
    }
    parts.join(":")
}

#[tauri::command]
async fn host_run(
    host: State<'_, Host>,
    command: RunCommand,
    heard: Channel<String>,
) -> Result<Ran, String> {
    let path = host.path.get_or_init(resolve_path).await;
    let mut process = Command::new(&command.program);
    process
        .args(&command.args)
        .env("PATH", path)
        .envs(&command.env)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    if let Some(cwd) = &command.cwd {
        tokio::fs::create_dir_all(cwd)
            .await
            .map_err(|error| format!("{cwd}: {error}"))?;
        process.current_dir(cwd);
    }
    let mut child = process
        .spawn()
        .map_err(|error| format!("{}: {error}", command.program))?;
    let mut stdin = child.stdin.take().ok_or("stdin was not piped")?;
    let stdout = child.stdout.take().ok_or("stdout was not piped")?;
    let mut stderr = child.stderr.take().ok_or("stderr was not piped")?;
    let input = command.input.unwrap_or_default();

    let write = async move {
        let _ = stdin.write_all(input.as_bytes()).await;
        let _ = stdin.shutdown().await;
    };
    let read_out = async {
        let mut reader = BufReader::new(stdout);
        let mut out = Vec::new();
        let mut line = Vec::new();
        while reader.read_until(b'\n', &mut line).await? > 0 {
            out.extend_from_slice(&line);
            let text = String::from_utf8_lossy(&line);
            let _ = heard.send(text.trim_end_matches(['\n', '\r']).to_owned());
            line.clear();
        }
        Ok::<_, std::io::Error>(out)
    };
    let read_err = async {
        let mut err = Vec::new();
        stderr.read_to_end(&mut err).await?;
        Ok::<_, std::io::Error>(err)
    };
    let ((), out, err) = tokio::join!(write, read_out, read_err);
    let status = child.wait().await.map_err(|error| error.to_string())?;
    Ok(Ran {
        code: status.code().unwrap_or(-1),
        out: String::from_utf8_lossy(&out.map_err(|error| error.to_string())?).into_owned(),
        err: String::from_utf8_lossy(&err.map_err(|error| error.to_string())?).into_owned(),
    })
}

#[tauri::command]
async fn host_request(host: State<'_, Host>, ask: Ask) -> Result<Answer, String> {
    let client = host
        .http
        .get_or_try_init(|| async {
            reqwest::Client::builder()
                .timeout(Duration::from_secs(60))
                .build()
        })
        .await
        .map_err(|error| error.to_string())?;
    let method =
        reqwest::Method::from_bytes(ask.method.as_bytes()).map_err(|error| error.to_string())?;
    let mut request = client.request(method, &ask.url);
    for (name, value) in &ask.headers {
        request = request.header(name, value);
    }
    if let Some(body) = ask.body {
        request = request.body(body);
    }
    let response = request.send().await.map_err(|error| error.to_string())?;
    let status = response.status().as_u16();
    let body = response.text().await.map_err(|error| error.to_string())?;
    Ok(Answer { status, body })
}

#[tauri::command(async)]
fn host_keep(name: String, value: String) -> Result<(), String> {
    security_framework::passwords::set_generic_password(SERVICE, &name, value.as_bytes())
        .map_err(|error| error.to_string())
}

#[tauri::command(async)]
fn host_recall(name: String) -> Result<String, String> {
    match security_framework::passwords::get_generic_password(SERVICE, &name) {
        Ok(value) => String::from_utf8(value).map_err(|error| error.to_string()),
        Err(error) if error.code() == ITEM_NOT_FOUND => Ok(String::new()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command(async)]
fn host_open(url: String) -> Result<(), String> {
    let parsed = tauri::Url::parse(&url).map_err(|error| error.to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(format!("{} links are not opened", parsed.scheme()));
    }
    let status = std::process::Command::new("/usr/bin/open")
        .arg(parsed.as_str())
        .status()
        .map_err(|error| error.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("open exited with {status}"))
    }
}

#[tauri::command(async)]
fn host_support(app: AppHandle) -> Result<String, String> {
    let dir = app
        .path()
        .data_dir()
        .map_err(|error| error.to_string())?
        .join(SUPPORT_DIR);
    std::fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    Ok(dir.to_string_lossy().into_owned())
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItemBuilder::with_id("open", "Open Sloperator").build(app)?;
    let quit = MenuItemBuilder::with_id("quit", "Quit").build(app)?;
    let menu = MenuBuilder::new(app)
        .item(&open)
        .separator()
        .item(&quit)
        .build()?;
    TrayIconBuilder::with_id("main")
        .icon_templated(tauri::include_image!("icons/tray.png"))
        .tooltip("Sloperator")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app)
        }))
        .manage(Host::default())
        .invoke_handler(tauri::generate_handler![
            host_run,
            host_request,
            host_keep,
            host_recall,
            host_open,
            host_support
        ])
        .setup(|app| {
            build_tray(app.handle())?;
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                handle.state::<Host>().path.get_or_init(resolve_path).await;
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
        .run(|app, event| {
            if let RunEvent::Reopen { .. } = event {
                show_main(app);
            }
        });
}
