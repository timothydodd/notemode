//! Per-user file associations on Windows (Settings > File associations), as the old
//! `FileAssociationService` made them: one ProgId per category (`NoteMode.Text`, …) under
//! HKCU\Software\Classes, with that category's icon from `Assets\FileIcons` next to the exe. The
//! uninstaller removes them (`NoteMode.iss`). In the Store package the manifest declares the file
//! types instead, and off Windows the OS handles it (macOS: Info.plist).

use serde::Serialize;

pub const CATEGORIES: &[(&str, &[&str], &str)] = &[
    ("Text", &[".txt", ".log", ".md", ".markdown", ".rst", ".csv", ".tsv"], "text.ico"),
    ("Config", &[".json", ".xml", ".yaml", ".yml", ".toml", ".ini", ".cfg", ".conf", ".env", ".properties"], "config.ico"),
    ("Web", &[".html", ".htm", ".css", ".scss", ".sass", ".less", ".svg"], "html.ico"),
    (
        "Programming",
        &[".cs", ".java", ".py", ".js", ".ts", ".jsx", ".tsx", ".c", ".cpp", ".h", ".hpp", ".go", ".rs", ".rb", ".php", ".swift", ".kt", ".scala", ".fs", ".fsx"],
        "csharp.ico",
    ),
    ("Script", &[".sh", ".bash", ".ps1", ".psm1", ".bat", ".cmd", ".lua", ".pl", ".r"], "shell.ico"),
    ("Data", &[".sql", ".graphql", ".proto"], "sql.ico"),
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileAssociation {
    pub extension: String,
    pub category: String,
    pub associated: bool,
}

pub fn list() -> Vec<FileAssociation> {
    let available = supported();
    CATEGORIES
        .iter()
        .flat_map(|(cat, exts, _)| {
            exts.iter().map(move |e| FileAssociation {
                extension: e.to_string(),
                category: cat.to_string(),
                associated: available && imp::is_associated(e),
            })
        })
        .collect()
}

fn category_of(ext: &str) -> Option<(&'static str, &'static str)> {
    CATEGORIES.iter().find(|(_, exts, _)| exts.contains(&ext)).map(|(c, _, icon)| (*c, *icon))
}

pub fn supported() -> bool {
    cfg!(windows) && !is_packaged()
}

pub fn set(ext: &str) -> std::io::Result<()> {
    let (category, icon) = category_of(ext).ok_or_else(|| std::io::Error::other(format!("{ext} is not a supported file type")))?;
    imp::set(ext, category, icon)
}

pub fn remove(ext: &str) -> std::io::Result<()> {
    if category_of(ext).is_none() {
        return Ok(());
    }
    imp::remove(ext)
}

pub fn notify_shell() {
    imp::notify_shell();
}

pub fn is_packaged() -> bool {
    imp::is_packaged()
}

#[cfg(windows)]
mod imp {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};
    use winreg::RegKey;

    const PROG_ID_PREFIX: &str = "NoteMode";
    const LEGACY_PROG_ID: &str = "NoteMode.Editor";

    fn classes() -> std::io::Result<RegKey> {
        RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags("Software\\Classes", KEY_READ | winreg::enums::KEY_WRITE)
    }

    fn is_ours(prog_id: &str) -> bool {
        prog_id == LEGACY_PROG_ID || super::CATEGORIES.iter().any(|(c, _, _)| prog_id == format!("{PROG_ID_PREFIX}.{c}"))
    }

    pub fn is_associated(ext: &str) -> bool {
        RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey(format!("Software\\Classes\\{ext}"))
            .and_then(|k| k.get_value::<String, _>(""))
            .map(|v| is_ours(&v))
            .unwrap_or(false)
    }

    pub fn set(ext: &str, category: &str, icon: &str) -> std::io::Result<()> {
        let exe = std::env::current_exe()?;
        let exe_s = exe.to_string_lossy().into_owned();
        let icon_path = exe.parent().map(|d| d.join("Assets").join("FileIcons").join(icon));
        let icon_value = match icon_path {
            Some(p) if p.is_file() => format!("\"{}\"", p.to_string_lossy()),
            _ => format!("\"{exe_s}\",0"),
        };
        let prog_id = format!("{PROG_ID_PREFIX}.{category}");
        let classes = classes()?;
        let (key, _) = classes.create_subkey(&prog_id)?;
        key.set_value("", &format!("NoteMode {category} File"))?;
        let (icon_key, _) = key.create_subkey("DefaultIcon")?;
        icon_key.set_value("", &icon_value)?;
        let (cmd, _) = key.create_subkey("shell\\open\\command")?;
        cmd.set_value("", &format!("\"{exe_s}\" \"%1\""))?;
        let (ext_key, _) = classes.create_subkey(ext)?;
        ext_key.set_value("", &prog_id)
    }

    pub fn remove(ext: &str) -> std::io::Result<()> {
        let classes = classes()?;
        let current = classes.open_subkey(ext).and_then(|k| k.get_value::<String, _>(""));
        if let Ok(v) = current {
            if is_ours(&v) {
                classes.delete_subkey_all(ext)?;
            }
        }
        Ok(())
    }

    pub fn notify_shell() {
        #[link(name = "shell32")]
        extern "system" {
            fn SHChangeNotify(event_id: i32, flags: u32, item1: *const core::ffi::c_void, item2: *const core::ffi::c_void);
        }
        const SHCNE_ASSOCCHANGED: i32 = 0x0800_0000;
        unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, 0, std::ptr::null(), std::ptr::null()) };
    }

    pub fn is_packaged() -> bool {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetCurrentPackageFullName(length: *mut u32, name: *mut u16) -> i32;
        }
        const APPMODEL_ERROR_NO_PACKAGE: i32 = 15700;
        let mut len: u32 = 0;
        // ERROR_INSUFFICIENT_BUFFER when packaged, APPMODEL_ERROR_NO_PACKAGE when not.
        unsafe { GetCurrentPackageFullName(&mut len, std::ptr::null_mut()) != APPMODEL_ERROR_NO_PACKAGE }
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn is_associated(_ext: &str) -> bool {
        false
    }
    pub fn set(_ext: &str, _category: &str, _icon: &str) -> std::io::Result<()> {
        Err(std::io::Error::other("not supported on this platform"))
    }
    pub fn remove(_ext: &str) -> std::io::Result<()> {
        Ok(())
    }
    pub fn notify_shell() {}
    pub fn is_packaged() -> bool {
        false
    }
}
