<p align="center">
  <img src="docs/store/store-hero-1920x1080.png" alt="NoteMode: the notepad that remembers everything">
</p>

# NoteMode

A lightweight, fast text editor that remembers your session. Close it, restart your PC, come back
next week: every tab is still open, including the ones you never saved. Free and open source, built
with Rust and [Tauri](https://tauri.app/).

## Features

- **Session that survives everything** - tabs, unsaved edits, window size, theme and panels come back exactly as you left them. Edits are cached to disk as you type, so nothing asks you to save before you can shut down
- **Notes** - text that doesn't need a file: name it, organise it in folders, find it in the Notes panel (Ctrl+Shift+N)
- **Search** - across every open tab or a whole folder, with results in context (Ctrl+Shift+F); find and replace in the current file (Ctrl+F / Ctrl+H)
- **Syntax highlighting** for 30+ languages, picked from the file extension or chosen from the status bar
- **Markdown preview** - flip any `.md` file or note into a rendered view (Ctrl+Shift+V)
- **Explorer panel** - the folder of the file you are in, one click to open a neighbour (Ctrl+E)
- **External changes** - a file changed by another program reloads by itself, or asks first if you have edits
- **Keeps your encoding** - UTF-8 with or without BOM, UTF-16 and legacy ANSI files are saved the way they were opened
- **Safe saves** - a file is replaced only once the new version is fully written; if a save fails (read-only, locked) you are told and your edits stay open
- **Dracula dark and light themes**, whitespace and line numbers, Ctrl+scroll zoom, drag to reorder tabs
- **Single window** - opening a file from Explorer while NoteMode is running adds a tab instead of a second window
- **Explorer integration** - "Edit with NoteMode" on any file, and per-type file associations in Settings

## Screenshots

![Close it. Your tabs are still there.](docs/store/screenshots/01-session.png)

| | |
| --- | --- |
| ![Notes](docs/store/screenshots/02-notes.png) | ![Search](docs/store/screenshots/03-search.png) |
| ![Markdown preview](docs/store/screenshots/04-markdown.png) | ![Light theme with the explorer](docs/store/screenshots/05-explorer.png) |

## Install

Windows 10/11 (x64). Uses the Microsoft Edge WebView2 runtime that Windows ships with (the installer
adds it if it is missing). Download from the
[latest release](https://github.com/timothydodd/notemode/releases/latest):

| Download | What it is |
| --- | --- |
| `NoteMode-Setup-<ver>.exe` | **Recommended.** Installs NoteMode, adds it to the Start menu, "Open with" and (optional) the Explorer context menu. Upgrades an older MSI install in place. |
| `NoteMode-v<ver>-win-x64.zip` | Portable: unzip anywhere and run `NoteMode.exe`. |

Upgrading from 0.4.x or earlier keeps everything: the new version reads the same `~/.notemode`
folder (tabs, notes, unsaved edits).

macOS 12 or later (Apple Silicon and Intel; published separately, not on GitHub Releases):

| Download | What it is |
| --- | --- |
| `NoteMode-<ver>-macos-universal.dmg` | Open it and drag NoteMode to Applications. |

The Mac app is signed with a Developer ID and notarized by Apple, so it opens without a security
warning.

`SHA256SUMS.txt` in each release lists the file hashes.

On Linux, build from source (below); NoteMode runs there too, without an installer.

## Keyboard shortcuts

On macOS use `Cmd` in place of `Ctrl`; Find and replace is `Cmd+Option+F`, Redo `Cmd+Shift+Z`, Quit `Cmd+Q`.

| Shortcut | Action |
|----------|--------|
| `Ctrl+N` | New tab |
| `Ctrl+O` | Open file |
| `Ctrl+S` / `Ctrl+Shift+S` | Save / Save As |
| `Ctrl+Shift+A` | Save all |
| `Ctrl+W` | Close tab |
| `Ctrl+F` / `Ctrl+H` | Find / Find and replace |
| `Ctrl+Shift+F` | Search in tabs and files |
| `Ctrl+E` | Explorer panel |
| `Ctrl+Shift+N` | Notes panel |
| `Ctrl+Shift+V` | Markdown preview |
| `Ctrl+Shift+W` | Show whitespace |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo |
| `Ctrl+Scroll` | Zoom (6-72 pt) |
| `Esc` | Close the focused panel |

## Where your data lives

Everything stays on your computer, in `~/.notemode` (`%USERPROFILE%\.notemode` on Windows):

- `state.json` - open tabs, window and panel settings
- `notes.json` - note titles and folders
- `cache/` - the text of notes and of unsaved edits

NoteMode makes no network connections ([privacy policy](docs/privacy.md)). Uninstalling leaves
`~/.notemode` in place so your notes are not lost.

## Building from source

```bash
git clone https://github.com/timothydodd/notemode.git
cd notemode
npm install
npm run tauri dev
```

Needs [Node.js](https://nodejs.org/) 22+, [Rust](https://rustup.rs/) and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS. Installers, the Store
package, code signing and releases are covered in [docs/building.md](docs/building.md). The
previous C# / Avalonia version is kept in `_archive/` for reference.

## Tech stack

- [Tauri 2](https://tauri.app/) and Rust - desktop shell, file handling, encodings, search
- [React](https://react.dev/) + TypeScript - user interface
- [CodeMirror 6](https://codemirror.net/) - text editor and syntax highlighting
- [marked](https://marked.js.org/) + [DOMPurify](https://github.com/cure53/DOMPurify) - Markdown preview

## License

[MIT](LICENSE).

## Contributing

This project does not accept code contributions, mainly for security reasons, and pull requests are
turned off. Bug reports and suggestions are welcome in
[Issues](https://github.com/timothydodd/notemode/issues). See [CONTRIBUTING.md](CONTRIBUTING.md).
