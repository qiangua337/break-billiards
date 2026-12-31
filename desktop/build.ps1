#requires -Version 7.2
[CmdletBinding()]
param([Parameter(Mandatory)][string]$WebViewArchive,[switch]$Verify)
$ErrorActionPreference='Stop'
if (-not $IsWindows -or -not [Environment]::Is64BitOperatingSystem) {throw 'Use Windows x64 with PowerShell 7.2 or later.'}
$root=Split-Path -Parent $PSScriptRoot
$app=Join-Path $root 'app'
$ws=Join-Path $root 'node_modules/ws'
if (-not (Test-Path -LiteralPath "$ws/package.json")) {$ws=Join-Path $app 'node_modules/ws'}
if (-not (Test-Path -LiteralPath "$ws/package.json")) {throw 'First run npm ci in the repository root.'}
$node=(Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$major=& $node -p "process.versions.node.split('.')[0]"
if ($LASTEXITCODE -or [int]$major -lt 24) {throw 'Install Node.js 24 or newer.'}
$compiler=Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) {throw 'Install .NET Framework 4.8.'}

# Official Microsoft.Web.WebView2 1.0.4443.33 NuGet package.
$archive=(Resolve-Path -LiteralPath $WebViewArchive).Path
$digest='A570CB0767DB31C525040C4F889AA32CEDBD71FF92D5FC2E0E98B85F9530D44B'
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $digest) {
    throw 'Unexpected WebView2 archive. Check the package version and SHA-256.'
}
$dest=Join-Path $PSScriptRoot 'out/Break'
$data=Join-Path $dest 'data'
$runtime=Join-Path $data 'app'
$libs=Join-Path $data 'window'
$notices=Join-Path $data 'licenses'
$wsDest=Join-Path $runtime 'node_modules/ws'
New-Item -ItemType Directory -Force -Path $runtime,$libs,$notices,$wsDest | Out-Null
$package=[IO.Compression.ZipFile]::OpenRead($archive)
try {
    foreach ($part in 'lib/net462/Microsoft.Web.WebView2.Core.dll','lib/net462/Microsoft.Web.WebView2.WinForms.dll','runtimes/win-x64/native/WebView2Loader.dll','LICENSE.txt','NOTICE.txt'){
        $entry=$package.GetEntry($part)
        if (!$entry) {throw "Missing SDK entry $part"}
        $file=if ($entry.Name.EndsWith('.dll')) {Join-Path $libs $entry.Name} else {Join-Path $notices ('WebView2-'+$entry.Name)}
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$file,$true)
    }
} finally {$package.Dispose()}

# Only include game assets and runtime dependencies, never a full checkout.
foreach ($name in 'index.html','app.mjs','render.mjs','server.mjs','sw.js','ui.css','manifest.webmanifest') {
    Copy-Item -LiteralPath (Join-Path $app $name) -Destination $runtime -Force
}
foreach ($folder in 'assets','shared') {
    $dir=Join-Path $runtime $folder
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $app $folder) -File |
        Where-Object {$_.Extension -in '.mjs','.js','.css','.woff2','.webp','.svg','.png','.txt','.md'} |
        Copy-Item -Destination $dir -Force
}
foreach ($name in 'package.json','LICENSE','index.js','wrapper.mjs','browser.js','lib'){
    Copy-Item -LiteralPath (Join-Path $ws $name) -Destination $wsDest -Recurse -Force
}
foreach ($name in 'LICENSE','THIRD_PARTY_NOTICES.md'){
    $file=Join-Path $root $name
    if (Test-Path -LiteralPath $file) {Copy-Item -LiteralPath $file -Destination $notices -Force}
}
if (Test-Path -LiteralPath "$root/licenses"){
    Get-ChildItem -LiteralPath "$root/licenses" -File | Where-Object { $_.Extension -in '.txt','.md' } | Copy-Item -Destination $notices -Force
}
$exe=Join-Path $dest 'Break.exe'
$core=Join-Path $libs 'Microsoft.Web.WebView2.Core.dll'
$forms=Join-Path $libs 'Microsoft.Web.WebView2.WinForms.dll'
$ico=Join-Path $PSScriptRoot 'icon.ico'
$options=@('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
    '/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll',
    "/reference:$core","/reference:$forms","/win32icon:$ico","/out:$exe",
    (Join-Path $PSScriptRoot 'Launcher.cs'),(Join-Path $PSScriptRoot 'Window.cs'))
& $compiler @options
if ($LASTEXITCODE) {throw 'C# compilation failed.'}
if ($Verify) {
    $proc=Start-Process -FilePath $exe -ArgumentList '--self-test' -WindowStyle Hidden -PassThru -Wait
    if ($proc.ExitCode) {throw "Loopback server test failed ($($proc.ExitCode))."}
    Write-Output 'Loopback desktop self-test passed.'
}
Write-Output $exe
