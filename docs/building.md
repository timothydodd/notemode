# Building and releasing

## Build and run

```bash
git clone https://github.com/timothydodd/notemode.git
cd notemode
npm install
npm run tauri dev
```

Needs Node.js 22+, Rust (stable) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/)
(WebView2 and the MSVC build tools on Windows, the Xcode Command Line Tools on macOS, WebKitGTK on
Linux).

Checks that run in CI:

```bash
cargo test -p notemode-core -p notemode-store
npx tsc --noEmit
python3 scripts/third-party-notices.py --check     # Python 3.10+
```

Set `NOTEMODE_HOME` to a scratch folder to run against test data instead of your own `~/.notemode`.

## Layout

```
crates/notemode-core/   Pure logic (session/notes models, encodings, line endings, search)
crates/notemode-store/  The disk: ~/.notemode, safe saves of user files, folder search
src-tauri/              Tauri shell: IPC commands, file associations, single instance
src/                    React + TypeScript UI (CodeMirror editor)
packaging/              Inno Setup script, MSIX manifest and assets, build and test scripts
docs/                   This file, the privacy policy, release notes, Store listing copy
_archive/               The previous C# / Avalonia app, for reference only
```

## Windows executable

```bash
npx tauri build --no-bundle
```

Produces `target/release/NoteMode.exe`. It needs the Microsoft Edge WebView2 runtime, which
Windows 10/11 include; the installer adds it when it is missing.

## macOS app

```bash
npx tauri build --bundles app,dmg                                         # this Mac's architecture
rustup target add x86_64-apple-darwin aarch64-apple-darwin
npx tauri build --target universal-apple-darwin --bundles app,dmg         # universal, as released
```

The bundle is in `target/[universal-apple-darwin/]release/bundle/{macos,dmg}/`. Its Info.plist lists
NoteMode under "Open With" for text and code files (`bundle.fileAssociations` in
`src-tauri/tauri.conf.json`); the icons in `src-tauri/icons` are generated from `app-icon.png` with
`npx tauri icon app-icon.png -o src-tauri/icons`.

Tauri signs the app ad hoc (`signingIdentity "-"`). That is not a Developer ID signature and the
app is not notarized, so Gatekeeper blocks a downloaded copy until its quarantine flag is removed
(`xattr -dr com.apple.quarantine /Applications/NoteMode.app`). Signing with a Developer ID and
notarizing needs a paid Apple Developer account and is not set up.

## Installer

`packaging/Build-Installer.ps1` stages the executable, the file-type icons, the license files and
the WebView2 bootstrapper, then compiles `packaging/installer/NoteMode.iss` with Inno Setup 6 into
`artifacts/NoteMode-Setup-<ver>.exe`:

```powershell
npx tauri build --no-bundle
.\packaging\Build-Installer.ps1 -Version 0.5.0
```

The installer is per machine (Program Files\NoteMode, the same folder and AppId as earlier
versions, so it upgrades them in place and file associations made in Settings keep working). It
adds a Start menu shortcut, an optional desktop shortcut, "Edit with NoteMode" / "Open NoteMode
here" in the Explorer context menu (a task the user can untick) and lists NoteMode under "Open
with". It installs WebView2 if missing, removes an MSI-installed NoteMode (0.2.x and earlier)
first, refuses to install over a newer version unless run with `/ALLOWDOWNGRADE`, and on uninstall
removes the file associations the app made for that user. Your notes and session in `~/.notemode`
are never touched.

`packaging/Test-Installer.ps1` smoke-tests it: silent install, files, shortcut, context menu,
upgrade over itself, uninstall (including the per-user associations), and an install without the
context menu task. It needs an elevated shell and changes the machine, so run it on a throwaway VM
(CI runs it on every tag and manual build).

## Microsoft Store package

`packaging/Build-Msix.ps1` packs the built `NoteMode.exe` into an MSIX for Store submission
(unsigned; Partner Center signs it). It needs the identity values from Partner Center > Product
identity, as parameters or as the `STORE_PACKAGE_NAME`, `STORE_PUBLISHER` and
`STORE_PUBLISHER_DISPLAY` environment variables. For a local sideload test run it with `-Sign`,
which creates a self-signed certificate and prints the two commands to install it.

The packaged app declares its file types in `packaging/Package.appxmanifest` and gets a `notemode`
command-line alias. It cannot write registry associations, so Settings hides them in the package.
The logo images in `packaging/Assets` and the store screenshots in `docs/store/` were made by the
old app's screenshot tool (`_archive/tools/NoteMode.UiPreview`); regenerate them by hand when the
UI changes. The privacy policy is `docs/privacy.md`.

## Releases

`.github/workflows/build.yml` builds every push and pull request to `main` on Windows (CI has no
macOS jobs; see [Mac release (local)](#mac-release-local)). Pushing a `v*` tag then builds the
installer, runs the installer smoke test, and only if that passes publishes a GitHub Release with:

- `NoteMode-v<ver>-win-x64.zip` (portable: `NoteMode.exe` and the license files)
- `NoteMode-Setup-<ver>.exe`
- `SHA256SUMS.txt` (verify with `sha256sum -c`) and `THIRD_PARTY_LICENSES.txt`

The same Windows files are then published on Drydock (the self-hosted release server) by the
`drydock` job.

The unsigned MSIX for Partner Center is a workflow artifact, not part of the release.

Every release needs a description, committed before tagging as `docs/releases/<tag>.md` (what
NoteMode is, what changed, which file to download; see `docs/releases/README.md`). The workflow
publishes it as the release body and fails a tag build straight away if it is missing.

Tag builds wait for approval: the job that signs and packages runs in the `release` environment,
which requires a reviewer and admits only `v*` tags. Approve it under Actions > the run > Review
deployments. Nothing is signed or published until then.

The version comes from the tag (`v1.2.3` is stamped into the executable through
`src-tauri/tauri.version.json` and becomes package 1.2.3.0). The versions in `Cargo.toml`,
`package.json` and `src-tauri/tauri.conf.json` are the fallback for local builds; bump them when
tagging.

Manual runs (Actions > Build > Run workflow) build the installer and MSIX from any branch for
testing. They are never code-signed and are versioned `0.0.<run>`, which the installer refuses to
put over an installed release.

### Mac release (local)

The Mac app is built on a Mac and published to Drydock by hand. From the release tag, with the
version in `src-tauri/tauri.version.json` (`{"version": "X.Y.Z"}`):

```bash
export CI=true   # the dmg step opens no Finder window
export TAURI_SIGNING_PRIVATE_KEY=... TAURI_SIGNING_PRIVATE_KEY_PASSWORD=...   # signs the update bundle
npx tauri build --target universal-apple-darwin --bundles app,dmg --features drydock-updates \
  --config src-tauri/tauri.version.json --config src-tauri/tauri.drydock.conf.json
```

Only this build checks for updates (cargo feature `drydock-updates` +
`src-tauri/tauri.drydock.conf.json`). From `target/universal-apple-darwin/release/bundle/`, copy
`dmg/*.dmg`, `macos/*.app.tar.gz` and `macos/*.app.tar.gz.sig` to
`NoteMode-<ver>-macos-universal.{dmg,app.tar.gz,app.tar.gz.sig}` (Drydock tells platform and
architecture apart by file name), then:

```bash
~/github/drydock/scripts/publish.sh notemode <ver> --notes-file docs/releases/v<ver>.md \
  NoteMode-<ver>-macos-universal.{dmg,app.tar.gz,app.tar.gz.sig}
```

It adds to the version's release (files of the same name are replaced).

### Code signing

Only tag builds are signed (Azure Trusted Signing). Each job gets only the permissions it needs:
the signing job alone can request an OIDC token, and only the final release job can write to the
repository. Third-party actions (Azure login, Trusted Signing, the release upload) are pinned to
commit SHAs. Signing switches itself on once this is set up in the GitHub repository settings:

- **Environment `release`**: deployment limited to `v*` tags, with a required reviewer. The signing
  job runs in it, so every signed build waits for approval.
- **Environment secrets** (in `release`, not the repository): `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`,
  `AZURE_SUBSCRIPTION_ID`, for an app registration whose federated credential names this repo's
  `release` environment and which has the "Trusted Signing Certificate Profile Signer" role.
- **Variables**: `SIGNING_ENDPOINT`, `SIGNING_ACCOUNT` and `SIGNING_PROFILE` (set last; it is what
  turns signing on).

Without them every signing step is skipped and the outputs are unsigned. The Store identity
secrets (`STORE_PACKAGE_NAME`, `STORE_PUBLISHER`, `STORE_PUBLISHER_DISPLAY`) are needed for a
Store-ready MSIX; without them the MSIX gets a local test identity.
