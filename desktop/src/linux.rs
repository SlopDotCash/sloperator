use std::path::Path;
use std::process::Stdio;
use std::time::{Duration, Instant};

use tokio::process::Command;

use super::{failed, Failure};

pub const FALLBACK_SHELL: &str = "/bin/bash";
pub const PNPM_HOME: &str = ".local/share/pnpm";
pub const NEAR_PATHS: &[&str] = &[".linuxbrew/bin"];
pub const FAR_PATHS: &[&str] = &["/home/linuxbrew/.linuxbrew/bin", "/snap/bin"];
pub const CODEX_BREW_ARGS: &[&str] = &["install", "codex"];
pub const CODEX_MISSING: &str = "npm or Homebrew is required to install codex";
const OPEN_SETTLE: Duration = Duration::from_secs(3);
const APPIMAGE_ONLY: &[&str] = &[
    "APPDIR",
    "APPIMAGE",
    "ARGV0",
    "OWD",
    "GTK_THEME",
    "PYTHONDONTWRITEBYTECODE",
];
const PTY_COLUMNS: u32 = 1000;
const PTY_ROWS: u32 = 50;
const GH_RECIPE: &str = r#"set -eu
case "$(uname -m)" in x86_64) arch=amd64 ;; aarch64|arm64) arch=arm64 ;; armv7l|armv6l) arch=armv6 ;; *) echo "no gh build for $(uname -m)" >&2; exit 1 ;; esac
tag="$(curl -fsSLI -o /dev/null -w '%{url_effective}' https://github.com/cli/cli/releases/latest)"
version="${tag##*/v}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
curl -fsSL "https://github.com/cli/cli/releases/download/v${version}/gh_${version}_linux_${arch}.tar.gz" | tar -xz -C "$work"
mkdir -p "$HOME/.local/bin"
install -m 0755 "$work/gh_${version}_linux_${arch}/bin/gh" "$HOME/.local/bin/gh"
"$HOME/.local/bin/gh" --version"#;

fn stat_fields(pid: i32) -> Option<Vec<String>> {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    Some(
        stat.rsplit_once(')')?
            .1
            .split_whitespace()
            .map(str::to_owned)
            .collect(),
    )
}

fn parent_pid(pid: i32) -> Option<i32> {
    stat_fields(pid)?.get(1)?.parse().ok()
}

pub fn zombie(pid: i32) -> bool {
    stat_fields(pid).is_some_and(|fields| fields.first().is_some_and(|state| state == "Z"))
}

pub fn child_pids(ppid: i32) -> Vec<i32> {
    if ppid <= 0 {
        return Vec::new();
    }
    let Ok(entries) = std::fs::read_dir("/proc") else {
        return Vec::new();
    };
    entries
        .filter_map(|entry| entry.ok()?.file_name().to_str()?.parse::<i32>().ok())
        .filter(|&pid| pid > 0 && pid != ppid && parent_pid(pid) == Some(ppid))
        .collect()
}

fn quoted(part: &str) -> String {
    format!("'{}'", part.replace('\'', r"'\''"))
}

pub fn pty_command(program: &Path, args: &[String], shell: Option<&str>) -> Command {
    let mut line = String::new();
    if let Some(shell) = shell.filter(|value| !value.is_empty()) {
        line.push_str(&format!("SHELL={}; export SHELL; ", quoted(shell)));
    }
    line.push_str(&format!(
        "stty rows {PTY_ROWS} cols {PTY_COLUMNS} 2>/dev/null; exec "
    ));
    line.push_str(&quoted(&program.to_string_lossy()));
    for arg in args {
        line.push(' ');
        line.push_str(&quoted(arg));
    }
    let mut wrapped = Command::new("/usr/bin/script");
    wrapped.args(["-q", "-e", "-c"]).arg(line).arg("/dev/null");
    wrapped
}

pub const PTY_SHELL: Option<&str> = Some("/bin/sh");

fn appdir() -> Option<String> {
    std::env::var_os("APPIMAGE")?;
    std::env::var("APPDIR").ok().filter(|dir| !dir.is_empty())
}

fn inside(appdir: &str, part: &str) -> bool {
    let root = appdir.trim_end_matches('/');
    part == root || part.starts_with(&format!("{root}/"))
}

pub fn bundled(part: &str) -> bool {
    appdir().is_some_and(|dir| inside(&dir, part))
}

fn scrubbed(
    appdir: &str,
    vars: impl Iterator<Item = (String, String)>,
) -> Vec<(String, Option<String>)> {
    vars.filter_map(|(key, value)| {
        if APPIMAGE_ONLY.contains(&key.as_str()) {
            return Some((key, None));
        }
        if !value.contains(appdir.trim_end_matches('/')) {
            return None;
        }
        let kept: Vec<&str> = value
            .split(':')
            .filter(|part| !part.is_empty() && !inside(appdir, part))
            .collect();
        Some((key, (!kept.is_empty()).then(|| kept.join(":"))))
    })
    .collect()
}

fn clean_std_env(command: &mut std::process::Command) {
    let Some(appdir) = appdir() else {
        return;
    };
    command.current_dir(std::env::var_os("HOME").unwrap_or_else(|| "/".into()));
    for (key, value) in scrubbed(&appdir, std::env::vars()) {
        match value {
            Some(value) => command.env(key, value),
            None => command.env_remove(key),
        };
    }
}

pub fn clean_env(command: &mut Command) {
    clean_std_env(command.as_std_mut());
}

pub fn tray_icon<R: tauri::Runtime>(
    builder: tauri::tray::TrayIconBuilder<R>,
) -> tauri::tray::TrayIconBuilder<R> {
    builder.icon(tauri::include_image!("icons/128x128.png"))
}

pub fn tray_shown() -> bool {
    let Ok(connection) = zbus::blocking::Connection::session() else {
        return false;
    };
    zbus::blocking::Proxy::new(
        &connection,
        "org.kde.StatusNotifierWatcher",
        "/StatusNotifierWatcher",
        "org.kde.StatusNotifierWatcher",
    )
    .and_then(|watcher| watcher.get_property::<bool>("IsStatusNotifierHostRegistered"))
    .unwrap_or(false)
}

pub fn app_menu<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<()> {
    let quit = tauri::menu::MenuItemBuilder::with_id("quit", "Quit Sloperator")
        .accelerator("CmdOrCtrl+Q")
        .build(app)?;
    let sloperator = tauri::menu::SubmenuBuilder::new(app, "Sloperator")
        .item(&quit)
        .build()?;
    let menu = tauri::menu::MenuBuilder::new(app)
        .item(&sloperator)
        .build()?;
    app.set_menu(menu)?;
    Ok(())
}

pub fn gh_fallback() -> Result<super::InstallSpec, Failure> {
    Ok(super::InstallSpec {
        program: "/bin/sh".into(),
        args: vec!["-c".to_owned(), GH_RECIPE.to_owned()],
    })
}

pub fn git_fallback() -> Result<super::InstallSpec, Failure> {
    Err(Failure {
        reason: "Missing",
        why: "install git with your distribution's package manager (for example `sudo apt install git` or `sudo dnf install git`)".to_owned(),
    })
}

pub fn open_url(target: &str) -> Result<(), Failure> {
    let mut opener = std::process::Command::new("xdg-open");
    opener
        .arg(target)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    clean_std_env(&mut opener);
    let mut child = opener.spawn().map_err(failed)?;
    let started = Instant::now();
    while started.elapsed() < OPEN_SETTLE {
        match child.try_wait().map_err(failed)? {
            Some(status) if status.success() => return Ok(()),
            Some(status) => return Err(failed(format!("xdg-open exited with {status}"))),
            None => std::thread::sleep(Duration::from_millis(50)),
        }
    }
    std::thread::spawn(move || child.wait());
    Ok(())
}

fn entry(service: &str, name: &str) -> Result<keyring::Entry, Failure> {
    keyring::Entry::new(service, name).map_err(failed)
}

pub fn keep_secret(service: &str, name: &str, value: &[u8]) -> Result<(), Failure> {
    entry(service, name)?.set_secret(value).map_err(failed)
}

pub fn forget_secret(service: &str, name: &str) -> Result<(), Failure> {
    match entry(service, name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(failed(error)),
    }
}

pub fn recall_secret(service: &str, name: &str) -> Result<String, Failure> {
    match entry(service, name)?.get_secret() {
        Ok(value) => String::from_utf8(value).map_err(failed),
        Err(keyring::Error::NoEntry) => Ok(String::new()),
        Err(error) => Err(failed(error)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn child_pids_finds_spawned_children() {
        let mut child = std::process::Command::new("/bin/sleep")
            .arg("5")
            .spawn()
            .expect("spawn sleep");
        let ours = i32::try_from(std::process::id()).expect("pid");
        let pid = i32::try_from(child.id()).expect("pid");
        assert!(child_pids(ours).contains(&pid));
        assert_eq!(parent_pid(pid), Some(ours));
        let _ = child.kill();
        let _ = child.wait();
    }

    #[test]
    fn scrubbed_restores_what_apprun_and_the_gtk_hook_changed() {
        let appdir = "/tmp/.mount_SloperPFhEIf";
        let env = [
            ("APPDIR", "/tmp/.mount_SloperPFhEIf"),
            ("APPIMAGE", "/home/a/Sloperator.AppImage"),
            ("GTK_THEME", "Adwaita:light"),
            ("PYTHONDONTWRITEBYTECODE", "1"),
            ("PYTHONHOME", "/tmp/.mount_SloperPFhEIf/usr/"),
            ("PYTHONPATH", "/tmp/.mount_SloperPFhEIf/usr/share/pyshared/:"),
            ("LD_LIBRARY_PATH", "/tmp/.mount_SloperPFhEIf/usr/lib/:/tmp/.mount_SloperPFhEIf/lib64/:"),
            ("GTK_PATH", "/tmp/.mount_SloperPFhEIf//usr/lib/gtk-3.0"),
            ("GSETTINGS_SCHEMA_DIR", "/tmp/.mount_SloperPFhEIf/usr/share/glib-2.0/schemas/:/tmp/.mount_SloperPFhEIf//usr/share/glib-2.0/schemas"),
            ("XDG_DATA_DIRS", "/tmp/.mount_SloperPFhEIf/usr/share/:/tmp/.mount_SloperPFhEIf/usr/share:/usr/share:/usr/local/share:/usr/share"),
            ("PATH", "/tmp/.mount_SloperPFhEIf/usr/bin/:/tmp/.mount_SloperPFhEIf/bin/:/home/a/.local/bin:/usr/bin"),
            ("GST_PLUGIN_SYSTEM_PATH_1_0", "/tmp/.mount_SloperPFhEIf/usr/lib/gstreamer-1.0:"),
            ("QT_QPA_PLATFORMTHEME", "gtk3"),
            ("OTHER", "/tmp/.mount_SloperPFhEIfX/kept"),
        ]
        .map(|(key, value)| (key.to_owned(), value.to_owned()));
        let result: std::collections::HashMap<_, _> =
            scrubbed(appdir, env.into_iter()).into_iter().collect();
        for gone in [
            "APPDIR",
            "APPIMAGE",
            "GTK_THEME",
            "PYTHONDONTWRITEBYTECODE",
            "PYTHONHOME",
            "PYTHONPATH",
            "LD_LIBRARY_PATH",
            "GTK_PATH",
            "GSETTINGS_SCHEMA_DIR",
            "GST_PLUGIN_SYSTEM_PATH_1_0",
        ] {
            assert_eq!(result.get(gone), Some(&None), "{gone}");
        }
        assert_eq!(
            result.get("XDG_DATA_DIRS"),
            Some(&Some("/usr/share:/usr/local/share:/usr/share".to_owned()))
        );
        assert_eq!(
            result.get("PATH"),
            Some(&Some("/home/a/.local/bin:/usr/bin".to_owned()))
        );
        assert_eq!(
            result.get("OTHER"),
            Some(&Some("/tmp/.mount_SloperPFhEIfX/kept".to_owned()))
        );
        assert!(!result.contains_key("QT_QPA_PLATFORMTHEME"));
    }

    #[test]
    fn pty_command_quotes_every_argument() {
        let command = pty_command(
            Path::new("/usr/bin/claude"),
            &["it's".to_owned(), "$HOME".to_owned()],
            Some("/usr/bin/fish"),
        );
        let args: Vec<_> = command
            .as_std()
            .get_args()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            args,
            [
                "-q",
                "-e",
                "-c",
                r"SHELL='/usr/bin/fish'; export SHELL; stty rows 50 cols 1000 2>/dev/null; exec '/usr/bin/claude' 'it'\''s' '$HOME'",
                "/dev/null",
            ]
        );
    }
}
