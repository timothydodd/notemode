<#
.SYNOPSIS
  Builds the Microsoft Store package (MSIX) for NoteMode.

.DESCRIPTION
  Packages the release executable (`npx tauri build --no-bundle`, signed first in CI), stamps the
  package manifest with the identity from Partner Center, and packs it with makeappx from the
  Windows SDK. The UI needs the Microsoft Edge WebView2 runtime, which Windows 10/11 ship with. The result is unsigned: Partner
  Center signs Store submissions. Use -Sign to sign with a self-signed certificate for sideload testing.

.PARAMETER PackageName
  Identity Name from Partner Center > Product identity (e.g. 12345TimDodd.NoteMode).
.PARAMETER Publisher
  Publisher from the same page (e.g. CN=1A2B3C4D-...).
.PARAMETER PublisherDisplay
  Publisher display name from the same page.
.PARAMETER Version
  Four-part package version. Store versions must end in .0.
.PARAMETER Exe
  The built executable (default: target\release\NoteMode.exe).

.EXAMPLE
  .\packaging\Build-Msix.ps1 -PackageName 12345TimDodd.NoteMode -Publisher "CN=..." -PublisherDisplay "Tim Dodd" -Version 1.0.0.0
.EXAMPLE
  .\packaging\Build-Msix.ps1 -Sign     # local test package with a self-signed certificate
#>
[CmdletBinding()]
param(
    [string]$PackageName = $env:STORE_PACKAGE_NAME,
    [string]$Publisher = $env:STORE_PUBLISHER,
    [string]$PublisherDisplay = $env:STORE_PUBLISHER_DISPLAY,
    [string]$Version = "1.0.0.0",
    [string]$Output = "artifacts",
    [string]$Exe = "",
    [switch]$Sign
)

$ErrorActionPreference = "Stop"
$root = Resolve-Path (Join-Path $PSScriptRoot "..")

if (-not $PackageName) { $PackageName = "NoteMode.Local" }
if (-not $Publisher) { $Publisher = "CN=NoteMode Local Test" }
if (-not $PublisherDisplay) { $PublisherDisplay = "NoteMode (local build)" }

# --- Locate makeappx / signtool from the Windows SDK -------------------------------------------
$kits = Join-Path ${env:ProgramFiles(x86)} "Windows Kits\10\bin"
$sdkBin = Get-ChildItem $kits -Directory -Filter "10.*" | Sort-Object Name -Descending |
    ForEach-Object { Join-Path $_.FullName "x64" } | Where-Object { Test-Path (Join-Path $_ "makeappx.exe") } | Select-Object -First 1
if (-not $sdkBin) { throw "makeappx.exe not found. Install the Windows 10/11 SDK (Visual Studio Installer > Individual components)." }
$makeappx = Join-Path $sdkBin "makeappx.exe"
$makepri = Join-Path $sdkBin "makepri.exe"
$signtool = Join-Path $sdkBin "signtool.exe"

# --- Stage the executable ------------------------------------------------------------------------
$stage = Join-Path $root "artifacts\msix-stage"
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item $stage -ItemType Directory | Out-Null
if (-not $Exe) { $Exe = Join-Path $root "target\release\NoteMode.exe" }
if (-not (Test-Path $Exe)) { throw "No executable at $Exe. Build it first: npx tauri build --no-bundle" }
Copy-Item $Exe (Join-Path $stage "NoteMode.exe")
foreach ($f in "LICENSE", "THIRD_PARTY_NOTICES.md") { Copy-Item (Join-Path $root $f) $stage }

# --- Manifest and assets ------------------------------------------------------------------------
Copy-Item (Join-Path $PSScriptRoot "Assets") (Join-Path $stage "Assets") -Recurse
$manifest = Get-Content (Join-Path $PSScriptRoot "Package.appxmanifest") -Raw
$manifest = $manifest.Replace("__PACKAGE_NAME__", $PackageName)
$manifest = $manifest.Replace("__PUBLISHER__", $Publisher)
$manifest = $manifest.Replace("__PUBLISHER_DISPLAY__", $PublisherDisplay)
$manifest = $manifest.Replace("__VERSION__", $Version)
Set-Content (Join-Path $stage "AppxManifest.xml") $manifest -Encoding UTF8

# --- Resource index -------------------------------------------------------------------------------
# The manifest refers to plain names (Assets\StoreLogo.png) while the files carry scale qualifiers
# (StoreLogo.scale-100.png, ...). resources.pri maps one to the other and lets Windows pick the right
# size for the display; without it makeappx rejects the manifest.
$priConfig = Join-Path $root "artifacts\priconfig.xml"
& $makepri createconfig /cf $priConfig /dq en-US /pv 10.0.0 /o
if ($LASTEXITCODE -ne 0) { throw "makepri createconfig failed" }
& $makepri new /pr $stage /cf $priConfig /of (Join-Path $stage "resources.pri") /mn (Join-Path $stage "AppxManifest.xml") /o
if ($LASTEXITCODE -ne 0) { throw "makepri new failed" }
Remove-Item $priConfig

# --- Pack -----------------------------------------------------------------------------------------
New-Item $Output -ItemType Directory -Force | Out-Null
$msix = Join-Path (Resolve-Path $Output) "NoteMode-$Version-x64.msix"
if (Test-Path $msix) { Remove-Item $msix }
& $makeappx pack /d $stage /p $msix /o
if ($LASTEXITCODE -ne 0) { throw "makeappx failed" }
Write-Host "Package: $msix"

# --- Optional self-signed signing for sideload testing -------------------------------------------
if ($Sign) {
    $cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Subject -eq $Publisher } | Select-Object -First 1
    if (-not $cert) {
        Write-Host "Creating self-signed certificate for $Publisher"
        $cert = New-SelfSignedCertificate -Type Custom -Subject $Publisher -KeyUsage DigitalSignature `
            -FriendlyName "NoteMode sideload" -CertStoreLocation Cert:\CurrentUser\My `
            -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.3", "2.5.29.19={text}")
    }
    & $signtool sign /fd SHA256 /sha1 $cert.Thumbprint /tr http://timestamp.digicert.com /td SHA256 $msix
    if ($LASTEXITCODE -ne 0) { throw "signtool failed" }

    $cerPath = [System.IO.Path]::ChangeExtension($msix, ".cer")
    Export-Certificate -Cert $cert -FilePath $cerPath | Out-Null
    Write-Host ""
    Write-Host "Signed. To install on a test machine, first trust the certificate (once, as administrator):"
    Write-Host "  Import-Certificate -FilePath `"$cerPath`" -CertStoreLocation Cert:\LocalMachine\Root"
    Write-Host "then double-click the .msix or run: Add-AppxPackage `"$msix`""
}
