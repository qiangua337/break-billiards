#requires -Version 7.2
[CmdletBinding()]
param([switch]$Verify)
$ErrorActionPreference='Stop'
if (-not $IsWindows) {throw 'Use Windows to compile the download utility.'}
$compiler=Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$dest=Join-Path (Split-Path -Parent $PSScriptRoot) 'out/Wifi'
New-Item -Path $dest -ItemType Directory -Force | Out-Null
$exe=Join-Path $dest 'AndroidDownload.exe'
$icon=Join-Path $PSScriptRoot '../icon.ico'
$options=@('/nologo','/target:winexe','/platform:anycpu','/codepage:65001','/optimize+','/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll',"/win32icon:$icon","/out:$exe")
foreach ($f in 'Program.cs','Code.cs','Transfer.cs') {$options+=Join-Path $PSScriptRoot $f}
& $compiler @options
if ($LASTEXITCODE) {throw 'Compilation failed.'}
if ($Verify) {
    $proc=Start-Process -FilePath $exe -ArgumentList '--self-test' -WindowStyle Hidden -PassThru -Wait
    if ($proc.ExitCode) {throw "Loopback download test failed ($($proc.ExitCode))."}
    & node.exe "$PSScriptRoot/verify.cjs" $dest
    if ($LASTEXITCODE) {throw 'QR verification failed. Install qrcode, jsqr and sharp in the project first.'}
    Write-Output 'Local HTTP, range requests, timeout and QR tests passed.'
}
Write-Output $exe
