use std::path::Path;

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
use tokio::process::Command;

use super::{failed, Failure};

pub const FALLBACK_SHELL: &str = "/bin/zsh";
pub const PTY_SHELL: Option<&str> = None;
pub const PNPM_HOME: &str = "Library/pnpm";
pub const NEAR_PATHS: &[&str] = &[];
pub const FAR_PATHS: &[&str] = &["/opt/homebrew/bin"];
pub const CODEX_BREW_ARGS: &[&str] = &["install", "--cask", "codex"];
const ITEM_NOT_FOUND: i32 = -25300;

extern "C" {
    fn proc_listchildpids(
        ppid: libc::pid_t,
        buffer: *mut libc::c_void,
        buffersize: libc::c_int,
    ) -> libc::c_int;
    static kSecAttrAccessible: CFStringRef;
}

pub fn child_pids(ppid: i32) -> Vec<i32> {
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

pub fn gone(_pid: i32) -> bool {
    false
}

pub fn pty_command(program: &Path, args: &[String], _shell: Option<&str>) -> Command {
    let mut wrapped = Command::new("/usr/bin/script");
    wrapped.args(["-q", "/dev/null"]).arg(program).args(args);
    wrapped
}

pub fn clean_env(_command: &mut Command) {}

pub fn open_url(target: &str) -> Result<(), Failure> {
    let status = std::process::Command::new("/usr/bin/open")
        .arg(target)
        .status()
        .map_err(failed)?;
    if status.success() {
        Ok(())
    } else {
        Err(failed(format!("open exited with {status}")))
    }
}

pub fn tray_icon<R: tauri::Runtime>(
    builder: tauri::tray::TrayIconBuilder<R>,
) -> tauri::tray::TrayIconBuilder<R> {
    builder.icon_templated(tauri::include_image!("icons/tray.png"))
}

pub fn bundled(_part: &str) -> bool {
    false
}

pub fn tray_shown() -> bool {
    true
}

pub fn app_menu<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<()> {
    use tauri::menu::{MenuItemBuilder, MenuItemKind, PredefinedMenuItem};

    let Some(menu) = app.menu() else {
        return Ok(());
    };
    let Some(MenuItemKind::Submenu(application)) = menu.items()?.into_iter().next() else {
        return Ok(());
    };
    let label = PredefinedMenuItem::quit(app, None)?.text()?;
    for item in application.items()? {
        if let MenuItemKind::Predefined(native) = item {
            if native.text()? == label {
                let quit = MenuItemBuilder::with_id("quit", &label)
                    .accelerator("CmdOrCtrl+Q")
                    .build(app)?;
                application.remove(&native)?;
                application.append(&quit)?;
                break;
            }
        }
    }
    Ok(())
}

pub fn prepare_process() {}

pub fn git_fallback() -> Result<super::InstallSpec, Failure> {
    Ok(super::InstallSpec {
        program: "/usr/bin/xcode-select".into(),
        args: vec!["--install".to_owned()],
    })
}

pub const CODEX_MISSING: &str = "npm or Homebrew is required to install codex";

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

pub fn keep_secret(service: &str, name: &str, value: &[u8]) -> Result<(), Failure> {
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

pub fn forget_secret(service: &str, name: &str) -> Result<(), Failure> {
    match security_framework::passwords::delete_generic_password(service, name) {
        Err(error) if error.code() != ITEM_NOT_FOUND => Err(failed(error)),
        _ => Ok(()),
    }
}

pub fn recall_secret(service: &str, name: &str) -> Result<String, Failure> {
    match security_framework::passwords::get_generic_password(service, name) {
        Ok(value) => String::from_utf8(value).map_err(failed),
        Err(error) if error.code() == ITEM_NOT_FOUND => Ok(String::new()),
        Err(error) => Err(failed(error)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
