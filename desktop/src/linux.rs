use std::ffi::{OsStr, OsString};
use std::os::unix::ffi::{OsStrExt, OsStringExt};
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
const TRAY_WAIT: Duration = Duration::from_millis(300);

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

pub fn gone(pid: i32) -> bool {
    stat_fields(pid).is_none_or(|fields| {
        fields
            .first()
            .is_some_and(|state| matches!(state.as_str(), "Z" | "X" | "x"))
    })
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

fn appdir() -> Option<OsString> {
    std::env::var_os("APPIMAGE")?;
    std::env::var_os("APPDIR").filter(|dir| !dir.is_empty())
}

fn root(appdir: &[u8]) -> &[u8] {
    let mut end = appdir.len();
    while end > 1 && appdir[end - 1] == b'/' {
        end -= 1;
    }
    &appdir[..end]
}

fn inside(appdir: &[u8], part: &[u8]) -> bool {
    let root = root(appdir);
    part == root || (part.starts_with(root) && part.get(root.len()) == Some(&b'/'))
}

pub fn bundled(part: &str) -> bool {
    appdir().is_some_and(|dir| inside(dir.as_bytes(), part.as_bytes()))
}

fn mentions(value: &[u8], appdir: &[u8]) -> bool {
    let root = root(appdir);
    value.windows(root.len()).any(|window| window == root)
}

fn host_data_dirs<'a>(appdir: &[u8], parts: &[&'a [u8]]) -> Vec<&'a [u8]> {
    let mut rest = parts
        .iter()
        .copied()
        .skip_while(|part| inside(appdir, part))
        .peekable();
    if rest.peek() == Some(&&b"/usr/share"[..]) {
        rest.next();
    }
    rest.filter(|part| !inside(appdir, part)).collect()
}

fn scrubbed(
    appdir: &OsStr,
    vars: impl Iterator<Item = (OsString, OsString)>,
) -> Vec<(OsString, Option<OsString>)> {
    let dir = appdir.as_bytes();
    vars.filter_map(|(key, value)| {
        if APPIMAGE_ONLY
            .iter()
            .any(|only| key.as_bytes() == only.as_bytes())
        {
            return Some((key, None));
        }
        let bytes = value.as_bytes();
        if !mentions(bytes, dir) {
            return None;
        }
        let parts: Vec<&[u8]> = bytes
            .split(|&byte| byte == b':')
            .filter(|part| !part.is_empty())
            .collect();
        let kept = if key == "XDG_DATA_DIRS" {
            host_data_dirs(dir, &parts)
        } else {
            parts
                .into_iter()
                .filter(|part| !inside(dir, part))
                .collect()
        };
        let restored = (!kept.is_empty()).then(|| OsString::from_vec(kept.join(&b':')));
        Some((key, restored))
    })
    .collect()
}

fn clean_std_env(command: &mut std::process::Command) {
    let Some(appdir) = appdir() else {
        return;
    };
    command.current_dir(std::env::var_os("HOME").unwrap_or_else(|| "/".into()));
    for (key, value) in scrubbed(&appdir, std::env::vars_os()) {
        match value {
            Some(value) => command.env(key, value),
            None => command.env_remove(key),
        };
    }
}

pub fn prepare_process() {
    if std::env::var_os("APPIMAGE").is_some() && std::env::var_os("APPIMAGE_GTK_THEME").is_none() {
        std::env::set_var("GTK_THEME", "Adwaita:dark");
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

fn tray_host_registered() -> bool {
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

pub fn tray_shown() -> bool {
    let (told, heard) = std::sync::mpsc::channel();
    std::thread::spawn(move || told.send(tray_host_registered()));
    heard.recv_timeout(TRAY_WAIT).unwrap_or(false)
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

pub fn git_help(manager: &str) -> Failure {
    let command = match manager {
        "/usr/bin/apt-get" => "sudo apt install git",
        "/usr/bin/dnf" => "sudo dnf install git",
        "/usr/bin/pacman" => "sudo pacman -S git",
        "/usr/bin/zypper" => "sudo zypper install git",
        _ => {
            return Failure {
                reason: "Missing",
                why: "Install git with your distribution's package manager, then check again"
                    .into(),
            }
        }
    };
    Failure {
        reason: "Missing",
        why: format!("Run `{command}` in a terminal, then check again"),
    }
}

fn git_install(
    graphical: bool,
    executable: impl Fn(&Path) -> bool,
) -> Result<super::InstallSpec, Failure> {
    let recipes: &[(&str, &[&str])] = &[
        ("/usr/bin/apt-get", &["install", "-y", "--no-remove", "git"]),
        ("/usr/bin/dnf", &["install", "-y", "git"]),
        ("/usr/bin/pacman", &["-S", "--needed", "--noconfirm", "git"]),
        ("/usr/bin/zypper", &["--non-interactive", "install", "git"]),
    ];
    let Some(&(manager, args)) = recipes
        .iter()
        .find(|(program, _)| executable(Path::new(program)))
    else {
        return Err(git_help(""));
    };
    if !graphical || !executable(Path::new(super::PKEXEC)) {
        return Err(git_help(manager));
    }
    Ok(super::InstallSpec {
        program: super::PKEXEC.into(),
        args: ["--disable-internal-agent", manager]
            .into_iter()
            .chain(args.iter().copied())
            .map(str::to_owned)
            .collect(),
    })
}

pub fn git_fallback() -> Result<super::InstallSpec, Failure> {
    let graphical = ["DISPLAY", "WAYLAND_DISPLAY"]
        .iter()
        .any(|key| std::env::var_os(key).is_some_and(|value| !value.is_empty()));
    git_install(graphical, super::runs)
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

    fn scrub(
        env: Vec<(OsString, OsString)>,
    ) -> std::collections::HashMap<OsString, Option<OsString>> {
        scrubbed(OsStr::new("/tmp/.mount_SloperPFhEIf"), env.into_iter())
            .into_iter()
            .collect()
    }

    fn texts(pairs: &[(&str, &str)]) -> Vec<(OsString, OsString)> {
        pairs
            .iter()
            .map(|(key, value)| (OsString::from(key), OsString::from(value)))
            .collect()
    }

    #[test]
    fn scrubbed_restores_what_apprun_and_the_gtk_hook_changed() {
        let result = scrub(texts(&[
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
        ]));
        let value = |key: &str| result.get(&OsString::from(key)).cloned();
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
            assert_eq!(value(gone), Some(None), "{gone}");
        }
        assert_eq!(
            value("XDG_DATA_DIRS"),
            Some(Some(OsString::from("/usr/local/share:/usr/share")))
        );
        assert_eq!(
            value("PATH"),
            Some(Some(OsString::from("/home/a/.local/bin:/usr/bin")))
        );
        assert_eq!(
            value("OTHER"),
            Some(Some(OsString::from("/tmp/.mount_SloperPFhEIfX/kept")))
        );
        assert_eq!(value("QT_QPA_PLATFORMTHEME"), None);
    }

    #[test]
    fn scrubbed_drops_xdg_data_dirs_the_hook_made_from_nothing() {
        let result = scrub(texts(&[(
            "XDG_DATA_DIRS",
            "/tmp/.mount_SloperPFhEIf/usr/share/:/tmp/.mount_SloperPFhEIf/usr/share:/usr/share:",
        )]));
        assert_eq!(result.get(&OsString::from("XDG_DATA_DIRS")), Some(&None));
    }

    #[test]
    fn scrubbed_keeps_values_that_are_not_utf8() {
        let latin1 = OsString::from_vec(b"/home/a/caf\xe9".to_vec());
        let mixed =
            OsString::from_vec(b"/tmp/.mount_SloperPFhEIf/usr/lib/:/home/a/caf\xe9/lib".to_vec());
        let result = scrub(vec![
            (OsString::from("OWD"), latin1.clone()),
            (OsString::from("PROJECT"), latin1),
            (OsString::from("LD_LIBRARY_PATH"), mixed),
        ]);
        assert_eq!(result.get(&OsString::from("OWD")), Some(&None));
        assert!(!result.contains_key(&OsString::from("PROJECT")));
        assert_eq!(
            result.get(&OsString::from("LD_LIBRARY_PATH")),
            Some(&Some(OsString::from_vec(b"/home/a/caf\xe9/lib".to_vec())))
        );
    }

    #[test]
    fn gh_fallback_needs_curl_or_wget() {
        use crate::gh_fallback;
        let empty =
            std::env::temp_dir().join(format!("sloperator-gh-empty-{}", std::process::id()));
        std::fs::create_dir_all(&empty).expect("dir");
        let missing = gh_fallback(&empty.to_string_lossy()).expect_err("no downloader");
        assert_eq!(missing.reason, "Missing");
        let wget = empty.join("wget");
        std::fs::write(&wget, "#!/bin/sh\n").expect("stub");
        std::fs::set_permissions(&wget, std::os::unix::fs::PermissionsExt::from_mode(0o755))
            .expect("chmod");
        let plan = gh_fallback(&empty.to_string_lossy()).expect("wget is enough");
        assert_eq!(plan.program, std::path::PathBuf::from("/bin/sh"));
        let _ = std::fs::remove_dir_all(&empty);
    }

    #[test]
    fn git_requires_a_desktop_prompt_and_a_system_package_manager() {
        for (manager, manual) in [
            ("/usr/bin/apt-get", "sudo apt install git"),
            ("/usr/bin/dnf", "sudo dnf install git"),
            ("/usr/bin/pacman", "sudo pacman -S git"),
            ("/usr/bin/zypper", "sudo zypper install git"),
        ] {
            let installed =
                |file: &Path| file == Path::new(manager) || file == Path::new("/usr/bin/pkexec");
            let plan = git_install(true, installed).expect("desktop package manager");
            assert_eq!(plan.program, Path::new("/usr/bin/pkexec"));
            assert_eq!(&plan.args[..2], ["--disable-internal-agent", manager]);
            assert_eq!(plan.args.last().map(String::as_str), Some("git"));
            let headless = git_install(false, installed).expect_err("no graphical desktop");
            assert_eq!(headless.reason, "Missing");
            assert!(headless.why.contains(manual));
            let no_prompt =
                git_install(true, |file| file == Path::new(manager)).expect_err("no pkexec");
            assert_eq!(no_prompt, headless);
        }
        assert!(git_install(true, |file| file.starts_with("/home")).is_err());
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
