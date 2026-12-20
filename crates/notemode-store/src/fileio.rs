//! Reading and saving the user's files (the old `TextFileIO`).
//!
//! - The encoding a file was read with is the one it is saved with; so is its line ending.
//! - A file another program holds open (a log being written) can still be read: Rust opens files
//!   with read/write/delete sharing on Windows.
//! - A save never leaves a half-written file: the new text goes to a temporary sibling first and
//!   then replaces the original (keeping its permissions, and on Windows its attributes and ACL).
//! - A read-only or protected file is reported, never worked around.

use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use notemode_core::encoding::TextEncoding;
use notemode_core::text::{apply_line_ending, normalize, LineEnding};
use serde::Serialize;

/// Bigger files are refused: the editor and the IPC bridge are not built for them.
pub const MAX_OPEN_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileStat {
    /// Last-write time, ms since the Unix epoch.
    pub modified_ms: f64,
    pub length: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContent {
    /// Line endings normalized to `\n`.
    pub text: String,
    pub encoding: TextEncoding,
    /// The file's (dominant) line ending; `None` when it has no line breaks.
    pub eol: Option<LineEnding>,
    pub stat: FileStat,
}

#[derive(Debug, thiserror::Error)]
pub enum FileError {
    #[error("{0}")]
    Io(#[from] std::io::Error),
    #[error("{name} is read-only.")]
    ReadOnly { name: String },
    #[error("{name} is too large to open ({size} MB; the limit is {limit} MB).")]
    TooLarge { name: String, size: u64, limit: u64 },
    #[error("{0}")]
    Encode(#[from] notemode_core::encoding::EncodeError),
}

fn file_name(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.display().to_string())
}

fn stat_of(meta: &std::fs::Metadata) -> FileStat {
    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0);
    FileStat { modified_ms: modified_ms.floor(), length: meta.len() }
}

/// Last-write time and length, read through an open handle: unlike the directory entry this is
/// current while another process is still writing (Windows can leave the entry stale). `None` when
/// the file is gone or can't be opened.
pub fn stat(path: &Path) -> Option<FileStat> {
    let f = File::open(path).ok()?;
    let meta = f.metadata().ok()?;
    meta.is_file().then(|| stat_of(&meta))
}

pub fn read_text_file(path: &Path) -> Result<FileContent, FileError> {
    let mut f = File::open(path)?;
    let meta = f.metadata()?;
    if meta.is_dir() {
        return Err(std::io::Error::other(format!("{} is a folder.", file_name(path))).into());
    }
    if meta.len() > MAX_OPEN_BYTES {
        return Err(FileError::TooLarge {
            name: file_name(path),
            size: meta.len() / (1024 * 1024),
            limit: MAX_OPEN_BYTES / (1024 * 1024),
        });
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    f.read_to_end(&mut bytes)?;
    // The length actually read, which is what tailing compares against next time.
    let mut stat = stat_of(&meta);
    stat.length = bytes.len() as u64;
    let (raw, encoding) = TextEncoding::decode(&bytes);
    Ok(FileContent { eol: LineEnding::detect(&raw), text: normalize(&raw), encoding, stat })
}

/// Saves `text` (normalized) with `eol` line endings in `encoding`, then returns the new stat.
pub fn save_text_file(path: &Path, text: &str, encoding: TextEncoding, eol: LineEnding) -> Result<FileStat, FileError> {
    let bytes = encoding.encode(&apply_line_ending(&normalize(text), eol))?;
    write_replacing(path, &bytes)?;
    stat(path).ok_or_else(|| std::io::Error::other("The file was saved but can't be read back.").into())
}

fn write_replacing(path: &Path, bytes: &[u8]) -> Result<(), FileError> {
    // Replace the file a symlink points to, not the link.
    let target: PathBuf = if path.is_symlink() { std::fs::canonicalize(path)? } else { path.to_path_buf() };

    let meta = match std::fs::metadata(&target) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(write_in_place(&target, bytes)?),
        Err(e) => return Err(e.into()),
    };
    // A rename into a writable folder would succeed even for a file we may not write.
    if meta.permissions().readonly() {
        return Err(FileError::ReadOnly { name: file_name(&target) });
    }
    if let Err(e) = std::fs::OpenOptions::new().write(true).open(&target) {
        if e.kind() == std::io::ErrorKind::PermissionDenied {
            return Err(e.into());
        }
        // Locked by another program: the replace below fails loudly too.
    }

    let dir = target.parent().map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from("."));
    let temp = dir.join(format!(".{}.{}.tmp", file_name(&target), uuid::Uuid::new_v4().simple()));
    if write_in_place(&temp, bytes).is_err() {
        // The folder doesn't allow new files, but the file itself may be writable.
        let _ = std::fs::remove_file(&temp);
        return Ok(write_in_place(&target, bytes)?);
    }

    match replace(&target, &temp, &meta) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => {
            let _ = std::fs::remove_file(&temp);
            Err(e.into())
        }
        Err(_) => {
            // File systems without an atomic replace (some network shares): write in place,
            // which still fails loudly if the file is locked.
            let _ = std::fs::remove_file(&temp);
            Ok(write_in_place(&target, bytes)?)
        }
    }
}

fn write_in_place(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut f = File::create(path)?;
    f.write_all(bytes)?;
    f.sync_all()
}

#[cfg(not(windows))]
fn replace(target: &Path, temp: &Path, original: &std::fs::Metadata) -> std::io::Result<()> {
    let _ = std::fs::set_permissions(temp, original.permissions());
    std::fs::rename(temp, target)
}

#[cfg(windows)]
fn replace(target: &Path, temp: &Path, _original: &std::fs::Metadata) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn ReplaceFileW(
            replaced: *const u16,
            replacement: *const u16,
            backup: *const u16,
            flags: u32,
            exclude: *mut core::ffi::c_void,
            reserved: *mut core::ffi::c_void,
        ) -> i32;
    }
    const REPLACEFILE_IGNORE_MERGE_ERRORS: u32 = 0x2;
    let wide = |p: &Path| p.as_os_str().encode_wide().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (t, r) = (wide(target), wide(temp));
    // Keeps the original's attributes, ACL and creation time.
    let ok = unsafe {
        ReplaceFileW(t.as_ptr(), r.as_ptr(), std::ptr::null(), REPLACEFILE_IGNORE_MERGE_ERRORS, std::ptr::null_mut(), std::ptr::null_mut())
    };
    if ok != 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn read_detects_encoding_and_eol_then_save_restores_them() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.txt");
        std::fs::write(&p, TextEncoding::Utf16Le.encode("one\r\ntwo\r\n").unwrap()).unwrap();
        let c = read_text_file(&p).unwrap();
        assert_eq!((c.text.as_str(), c.encoding, c.eol), ("one\ntwo\n", TextEncoding::Utf16Le, Some(LineEnding::CrLf)));
        save_text_file(&p, "one\ntwo\nthree", c.encoding, c.eol.unwrap()).unwrap();
        assert_eq!(std::fs::read(&p).unwrap(), TextEncoding::Utf16Le.encode("one\r\ntwo\r\nthree").unwrap());
    }

    #[test]
    fn save_creates_new_files_and_reports_stat() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("new.md");
        let st = save_text_file(&p, "hi\n", TextEncoding::Utf8, LineEnding::Lf).unwrap();
        assert_eq!(st.length, 3);
        assert_eq!(stat(&p).unwrap().length, 3);
        assert!(stat(&dir.path().join("missing")).is_none());
    }

    #[test]
    fn read_only_files_are_refused_and_kept() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("ro.txt");
        std::fs::write(&p, "keep").unwrap();
        let mut perms = std::fs::metadata(&p).unwrap().permissions();
        perms.set_readonly(true);
        std::fs::set_permissions(&p, perms).unwrap();
        let err = save_text_file(&p, "new", TextEncoding::Utf8, LineEnding::Lf).unwrap_err();
        assert!(matches!(err, FileError::ReadOnly { .. }), "{err}");
        assert_eq!(std::fs::read_to_string(&p).unwrap(), "keep");
        let mut perms = std::fs::metadata(&p).unwrap().permissions();
        #[allow(clippy::permissions_set_readonly_false)]
        perms.set_readonly(false);
        std::fs::set_permissions(&p, perms).unwrap();
    }

    #[test]
    fn unencodable_text_is_refused_before_touching_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("ansi.txt");
        std::fs::write(&p, [b'c', b'a', b'f', 0xE9]).unwrap();
        let c = read_text_file(&p).unwrap();
        assert_eq!((c.text.as_str(), c.encoding), ("café", TextEncoding::Windows1252));
        assert!(matches!(save_text_file(&p, "日本", c.encoding, LineEnding::Lf), Err(FileError::Encode(_))));
        assert_eq!(std::fs::read(&p).unwrap(), vec![b'c', b'a', b'f', 0xE9]);
    }

    #[cfg(unix)]
    #[test]
    fn save_keeps_permissions_and_follows_symlinks() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().join("real.sh");
        std::fs::write(&real, "old").unwrap();
        std::fs::set_permissions(&real, std::fs::Permissions::from_mode(0o750)).unwrap();
        let link = dir.path().join("link.sh");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        save_text_file(&link, "new", TextEncoding::Utf8, LineEnding::Lf).unwrap();
        assert!(link.is_symlink());
        assert_eq!(std::fs::read_to_string(&real).unwrap(), "new");
        assert_eq!(std::fs::metadata(&real).unwrap().permissions().mode() & 0o777, 0o750);
    }
}
