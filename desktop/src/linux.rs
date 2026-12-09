use std::path::Path;
use std::process::Stdio;
use std::time::{Duration, Instant};

use tokio::process::Command;

use super::{failed, Failure};

pub const FALLBACK_SHELL: &str = "/bin/bash";
pub const NEAR_PATHS: &[&str] = &[".local/share/pnpm", ".linuxbrew/bin"];
pub const FAR_PATHS: &[&str] = &["/home/linuxbrew/.linuxbrew/bin", "/snap/bin"];
pub const CODEX_BREW_ARGS: &[&str] = &["install", "codex"];
pub const GH_MISSING: &str = "Homebrew is required to install gh (install gh with your distribution's package manager or from https://cli.github.com)";
pub const CODEX_MISSING: &str = "npm or Homebrew is required to install codex";
const OPEN_SETTLE: Duration = Duration::from_secs(3);
const APPIMAGE_ENV: &[&str] = &[
    "APPDIR",
    "APPIMAGE",
    "ARGV0",
    "OWD",
    "GI_TYPELIB_PATH",
    "GIO_MODULE_DIR",
    "GSETTINGS_SCHEMA_DIR",
    "GTK_DATA_PREFIX",
    "GTK_EXE_PREFIX",
    "GTK_IM_MODULE_FILE",
    "GTK_PATH",
    "GTK_THEME",
];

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
    line.push_str("exec ");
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

fn host_data_dirs(appdir: &str, current: &str) -> Option<String> {
    let prefix = format!("{appdir}/usr/share:/usr/share:");
    let kept = current.strip_prefix(&prefix).unwrap_or(current);
    (!kept.is_empty()).then(|| kept.to_owned())
}

fn clean_std_env(command: &mut std::process::Command) {
    let Some(appdir) = std::env::var_os("APPIMAGE").and(std::env::var("APPDIR").ok()) else {
        return;
    };
    for key in APPIMAGE_ENV {
        command.env_remove(key);
    }
    match host_data_dirs(&appdir, &std::env::var("XDG_DATA_DIRS").unwrap_or_default()) {
        Some(dirs) => command.env("XDG_DATA_DIRS", dirs),
        None => command.env_remove("XDG_DATA_DIRS"),
    };
}

pub fn clean_env(command: &mut Command) {
    clean_std_env(command.as_std_mut());
}

pub fn tray_icon<R: tauri::Runtime>(
    builder: tauri::tray::TrayIconBuilder<R>,
) -> tauri::tray::TrayIconBuilder<R> {
    builder.icon(tauri::include_image!("icons/128x128.png"))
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
    fn host_data_dirs_drops_what_the_appimage_prepended() {
        assert_eq!(
            host_data_dirs("/tmp/.mount_x", "/tmp/.mount_x/usr/share:/usr/share:/home/a/.local/share/flatpak/exports/share:/usr/local/share:/usr/share"),
            Some("/home/a/.local/share/flatpak/exports/share:/usr/local/share:/usr/share".to_owned())
        );
        assert_eq!(
            host_data_dirs("/tmp/.mount_x", "/tmp/.mount_x/usr/share:/usr/share:"),
            None
        );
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
                r"SHELL='/usr/bin/fish'; export SHELL; exec '/usr/bin/claude' 'it'\''s' '$HOME'",
                "/dev/null",
            ]
        );
    }
}
