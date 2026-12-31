#requires -Version 7.2
[CmdletBinding()]
param(
  [uri]$Url=$env:MOBILE_ROOT,
  [ValidateRange(1,2100000000)][int]$VersionCode=8,
  [ValidatePattern('^[0-9]+(?:[.][0-9]+){1,3}(?:-[a-zA-Z0-9.]+)?$')][string]$VersionName='1.9.0',
  [string]$FallbackHtml=(Join-Path $PSScriptRoot '../direct18/offline.html'),
  [switch]$Unsigned,
  [switch]$Check
)
$ErrorActionPreference='Stop'
if (-not $IsWindows) {throw 'The pinned toolchain targets x64 Windows.'}
if (-not $Url -or -not $Url.IsAbsoluteUri -or $Url.Scheme -ne 'https' -or $Url.UserInfo -or $Url.Query -or $Url.Fragment -or $Url.HostNameType -ne [UriHostNameType]::Dns -or $Url.AbsolutePath -ne '/') {
  throw 'Set MOBILE_ROOT or pass -Url with an HTTPS origin (no path, credentials, query or fragment).'
}
$FallbackHtml=(Resolve-Path -LiteralPath $FallbackHtml).Path
if (-not $FallbackHtml.EndsWith('.html') -or (Get-Item -LiteralPath $FallbackHtml).Length -eq 0) { throw 'Fallback must be a nonempty HTML file.' }
foreach($name in 'AndroidManifest.xml','../app/assets/icon512.png','src/GameActivity.java','src/Documents.java','src/export.js','tools.ps1'){
  if(-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot $name) -PathType Leaf)){throw "Missing input $name"}
}
if($Check){Write-Output 'Android input files and HTTPS origin checked.'; return}

function Invoke-BreakAndroid {
  param([string]$Exe,[string[]]$Arguments,[string]$Pass='')
  $info=[Diagnostics.ProcessStartInfo]::new((Resolve-Path -LiteralPath $Exe).Path)
  $info.WorkingDirectory=(Get-Location).Path
  $info.UseShellExecute=$false
  $info.CreateNoWindow=$true
  foreach($a in $Arguments) { $info.ArgumentList.Add($a) }
  if($Pass) { $info.Environment['BREAK_DEBUG_STOREPASS']=$Pass }
  $info.Environment['TEMP']=(Resolve-Path -LiteralPath 'build/temp').Path
  $info.Environment['TMP']=$info.Environment['TEMP']
  $p=[Diagnostics.Process]::Start($info)
  try {
    $p.WaitForExit()
    if($p.ExitCode) { throw "Build command failed: $Exe (exit $($p.ExitCode))" }
  } finally { $p.Dispose() }
}

# Generate a per-checkout test identity. The release path never opens this file.
function Protect-BreakDebugKey {
  param([string]$Keytool)
  $keystore='.local/community-debug.p12'
  $metadata='.local/community-debug.dpapi'
  New-Item -ItemType Directory -Force -Path '.local' | Out-Null
  if((Test-Path -LiteralPath $keystore) -and (Test-Path -LiteralPath $metadata)){
    $encrypted=ConvertTo-SecureString (Get-Content -Raw -LiteralPath $metadata).Trim()
    return ConvertFrom-SecureString $encrypted -AsPlainText
  }
  if((Test-Path -LiteralPath $keystore) -or (Test-Path -LiteralPath $metadata)){
    throw 'Incomplete debug identity. Restore the matching .local pair before continuing.'
  }
  $pw=[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(36))
  ConvertTo-SecureString $pw -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $metadata -Encoding ascii
  Invoke-BreakAndroid $Keytool @('-J-Duser.home=build/temp','-genkeypair','-noprompt','-alias','community-debug',
    '-keystore',$keystore,'-storetype','PKCS12','-keyalg','RSA','-keysize','3072','-validity','10000',
    '-dname','CN=BREAK Community Debug','-storepass:env','BREAK_DEBUG_STOREPASS') $pw
  return $pw
}

Push-Location $PSScriptRoot
try {
  & ./tools.ps1
  $jdk='tools/jdk-17.0.21.1+2/bin'
  $bt='tools/android-16'
  $sdk='tools/android-36/android.jar'
  $folder='build/job-'+[guid]::NewGuid().ToString('N').Substring(0,10)
  $stage='build/temp'
  New-Item -ItemType Directory -Force -Path $folder,$stage,"$folder/res/mipmap-xxxhdpi","$folder/assets","$folder/classes","$folder/dex" | Out-Null
  $opts=@('-Xmx256m','-Dfile.encoding=UTF-8','-Duser.home=build/temp','-Djava.io.tmpdir=build/temp')
  $origin=$Url.GetLeftPart([UriPartial]::Authority)
  $entry=$Url.AbsoluteUri
  $enabled='true'
  @"
package club.breakgame.billiards.community;
final class Endpoint {
  static final String HOME = "$entry";
  static final String ORIGIN = "$origin";
  static final String HOST = "$($Url.Host)";
  static final int PORT = $($Url.Port);
  static final boolean FALLBACK = $enabled;
}
"@ | Set-Content -LiteralPath "$folder/Endpoint.java" -Encoding utf8NoBOM
  Copy-Item -LiteralPath '../app/assets/icon512.png' -Destination "$folder/res/mipmap-xxxhdpi/ic_launcher.png"
  Copy-Item -LiteralPath 'src/export.js' -Destination "$folder/assets/export.js"
  Copy-Item -LiteralPath $FallbackHtml -Destination "$folder/assets/offline.html"
  Invoke-BreakAndroid "$bt/aapt2.exe" @('compile','--dir',"$folder/res",'-o',"$folder/res.zip")
  Invoke-BreakAndroid "$bt/aapt2.exe" @('link','-I',$sdk,'--manifest','AndroidManifest.xml','--min-sdk-version','26','--target-sdk-version','36','--version-code',"$VersionCode",'--version-name',$VersionName,'-A',"$folder/assets",'-o',"$folder/raw.apk","$folder/res.zip")
  Invoke-BreakAndroid "$jdk/javac.exe" @('-J-Xmx192m','-J-Dfile.encoding=UTF-8','-J-Duser.language=en','-encoding','UTF-8','--release','8','-classpath',$sdk,'-g:none','-d',"$folder/classes",'src/GameActivity.java','src/Documents.java',"$folder/Endpoint.java")
  Invoke-BreakAndroid "$jdk/jar.exe" @('--create','--file',"$folder/classes.jar",'-C',"$folder/classes",'.')
  Invoke-BreakAndroid "$jdk/java.exe" ($opts+@('-cp',"$bt/lib/d8.jar",'com.android.tools.r8.D8','--release','--min-api','26','--lib',$sdk,'--output',"$folder/dex","$folder/classes.jar"))
  Invoke-BreakAndroid "$jdk/jar.exe" @('--update','--file',"$folder/raw.apk",'-C',"$folder/dex",'classes.dex')
  Invoke-BreakAndroid "$bt/zipalign.exe" @('-f','4',"$folder/raw.apk","$folder/aligned.apk")

  $artifact="$folder/aligned.apk"
  $kind='unsigned'
  if(-not $Unsigned){
    $kind='debug'
    $artifact="$folder/signed.apk"
    $password=Protect-BreakDebugKey "$jdk/keytool.exe"
    $signer=$opts+@('-jar',"$bt/lib/apksigner.jar")
    Invoke-BreakAndroid "$jdk/java.exe" ($signer+@('sign','--ks','.local/community-debug.p12','--ks-key-alias','community-debug','--ks-pass','env:BREAK_DEBUG_STOREPASS','--key-pass','env:BREAK_DEBUG_STOREPASS','--v4-signing-enabled','false','--out',$artifact,"$folder/aligned.apk")) $password
    $password=$null
    Invoke-BreakAndroid "$jdk/java.exe" ($signer+@('verify','--verbose',$artifact))
  }

  $manifest=(& "$bt/aapt2.exe" dump xmltree $artifact --file AndroidManifest.xml) -join "`n"
  if ($LASTEXITCODE -or $manifest -notmatch 'screenOrientation.*=(?:0x)?6\b' -or $manifest -notmatch 'package="club\.breakgame\.billiards\.community"') {
    throw 'APK landscape orientation or package identity mismatch.'
  }
  Invoke-BreakAndroid "$bt/zipalign.exe" @('-c','4',$artifact)
  Invoke-BreakAndroid "$bt/aapt2.exe" @('dump','permissions',$artifact)
  $permissions=@(& "$bt/aapt2.exe" dump permissions $artifact | Where-Object { $_ -match '^uses-permission' })
  if($LASTEXITCODE -or $permissions.Count -ne 1 -or $permissions[0] -notmatch "name='android.permission.INTERNET'") { throw 'Unexpected Android permissions' }
  $archive=[IO.Compression.ZipFile]::OpenRead((Resolve-Path $artifact).Path)
  try {
    $classes=$archive.GetEntry('classes.dex')
    $offline=$archive.GetEntry('assets/offline.html')
    if([bool]$offline -ne [bool]$FallbackHtml -or -not $classes) { throw 'Unexpected APK payload' }
    if($archive.Entries.FullName -match '(^|/)(private|[.]local)/|[.](p12|pfx|dpapi|jks|keystore|pem|key)$') { throw 'Private material in Android package' }
    if($FallbackHtml) {
      $stream=$offline.Open()
      try { $embedded=(Get-FileHash -InputStream $stream -Algorithm SHA256).Hash }
      finally { $stream.Dispose() }
      if ($embedded -ne (Get-FileHash -LiteralPath $FallbackHtml -Algorithm SHA256).Hash){throw 'Embedded offline page mismatch'}
      Write-Output "Offline HTML SHA256: $embedded"
    }
  } finally { $archive.Dispose() }

  $apk="build/BREAK-community-$VersionName-$kind.apk"
  Copy-Item -LiteralPath $artifact -Destination $apk -Force
  Write-Output "APK: $((Resolve-Path $apk).Path)"
  Write-Output "Home: $entry | Version: $VersionName ($VersionCode) | Variant: $kind"
  Write-Output "SHA256: $((Get-FileHash -Algorithm SHA256 -LiteralPath $apk).Hash)"
} finally {
  $password=$null
  Pop-Location
}
