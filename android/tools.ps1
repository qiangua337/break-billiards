#requires -Version 7.2
# All paths are relative to this directory. No registry changes or global SDK.
$ErrorActionPreference = 'Stop'
function Get-BreakTool {
  param([string]$Id,[string]$Source,[string]$Digest,[string[]]$Members)
  $archive = Join-Path 'downloads' "$Id.zip"
  if (-not (Test-Path -LiteralPath $archive)) {
    & curl.exe -fsSL --proto '=https' --proto-redir '=https' --retry 3 --connect-timeout 20 --max-time 480 $Source -o "$archive.part"
    if ($LASTEXITCODE) { throw "Could not retrieve $Id" }
    if ((Get-FileHash -LiteralPath "$archive.part" -Algorithm SHA256).Hash -ne $Digest) { throw "$Id download hash mismatch" }
    Move-Item -LiteralPath "$archive.part" -Destination $archive
  }
  if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $Digest) { throw "$Id archive hash mismatch" }
  if (-not (Test-Path -LiteralPath "tools/$Digest.ready")) {
    & tar.exe -xf $archive -C tools @Members
    if ($LASTEXITCODE) { throw "Extraction failed for $Id" }
    Set-Content -LiteralPath "tools/$Digest.ready" -Value $Source -Encoding utf8NoBOM
  }
}
Push-Location $PSScriptRoot
try {
  New-Item -ItemType Directory -Path tools,downloads -Force | Out-Null
  # Verify the pinned archives. SHA-256 for Microsoft OpenJDK is published at
  # the same URL with .sha256sum.txt appended. SDK archives were also matched
  # against sizes and digests in Google's repository2-3.xml.
  Get-BreakTool jdk 'https://aka.ms/download-jdk/microsoft-jdk-17.0.21.1-1-windows-x64.zip' '364901796b376c427b4a0ff1caebc7ed37c0b055d6a1846b2e2258fc3b166683' @('jdk-17.0.21.1+2/bin','jdk-17.0.21.1+2/conf','jdk-17.0.21.1+2/lib','jdk-17.0.21.1+2/legal')
  Get-BreakTool sdk 'https://dl.google.com/android/repository/platform-36_r02.zip' '37607369A28C5B640B3A7998868D45898EBCB777565A0E85F9ACF36F29631D2E' @('android-36/android.jar')
  Get-BreakTool tools 'https://dl.google.com/android/repository/build-tools_r36_windows.zip' 'AA1095CB14D83E483818A748A2C06FAAEB8E601561B06A356A119A1B2CA280D3' @('android-16/aapt2.exe','android-16/zipalign.exe','android-16/libwinpthread-1.dll','android-16/lib/d8.jar','android-16/lib/apksigner.jar','android-16/NOTICE.txt')
} finally { Pop-Location }
