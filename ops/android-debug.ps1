[CmdletBinding()]
param(
    [ValidateSet('x86_64', 'arm64-v8a')]
    [string]$Architecture = 'x86_64',
    [switch]$VerifyOnly
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$project = Join-Path $root 'apps\mobile\android'
$apk = Join-Path $project 'app\build\outputs\apk\debug\app-debug.apk'
$originalJava = $env:JAVA_HOME
$originalAndroid = $env:ANDROID_HOME
$originalMode = $env:NODE_ENV

try {
    $javaHomes = @($env:JAVA_HOME)
    $compiler = Get-Command javac.exe -ErrorAction SilentlyContinue
    if ($compiler) {
        $javaHomes += Split-Path -Parent (Split-Path -Parent $compiler.Source)
    }
    $javaHomes += "$env:ProgramFiles\Android\Android Studio\jbr"
    $jdk = $javaHomes | Where-Object {
        $_ -and (Test-Path "$_\bin\javac.exe") -and (Test-Path "$_\release") -and
        (Select-String -Path "$_\release" -Quiet -Pattern '^JAVA_VERSION="(17|21)[."]')
    } | Select-Object -First 1
    if (!$jdk) { throw 'Set JAVA_HOME to a JDK 17 or 21 installation.' }
    $env:JAVA_HOME = $jdk
    if (!$env:ANDROID_HOME) { $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk" }
    $tools = Join-Path $env:ANDROID_HOME 'build-tools\36.0.0'
    if (!$VerifyOnly) {
        if (!(Test-Path "$project\gradlew.bat")) {
            throw 'Run npm exec -w @sptm/mobile -- expo prebuild --platform android --no-install first.'
        }
        $env:NODE_ENV = 'development'
        # A short path keeps generated Ninja object paths within the Windows limit.
        $drive = 'Q:', 'R:', 'S:', 'T:', 'U:', 'V:' | Where-Object {
            !(Test-Path "$_\")
        } | Select-Object -First 1
        if (!$drive) { throw 'No free drive letter available for the temporary build path.' }
        subst.exe $drive $root
        if ($LASTEXITCODE -ne 0) { throw 'Could not map the project directory.' }
        try {
            Push-Location "$drive\"
            try {
                $android = "$drive\apps\mobile\android"
                & "$android\gradlew.bat" -p $android :app:assembleDebug "-PreactNativeArchitectures=$Architecture" --max-workers=2 --console=plain
                if ($LASTEXITCODE -ne 0) { throw 'Android build failed.' }
            } finally {
                Pop-Location
            }
        } finally {
            subst.exe $drive /D
            if ($LASTEXITCODE -ne 0) { Write-Warning "Could not release drive $drive" }
        }
    }
    if (!(Test-Path $apk)) { throw "APK not found at $apk" }
    $signature = & "$tools\apksigner.bat" verify --print-certs $apk
    if ($LASTEXITCODE -ne 0) { throw 'APK signature verification failed.' }
    $metadata = & "$tools\aapt.exe" dump badging $apk
    if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect APK.' }
    $package = (Get-Content "$root\apps\mobile\app.json" -Raw | ConvertFrom-Json).expo.android.package
    if (!($metadata -match "^package: name='$([regex]::Escape($package))'")) { throw 'APK package mismatch.' }
    if (!(($metadata -match '^native-code:') -match "'$Architecture'")) { throw 'APK architecture mismatch.' }
    $fingerprint = ($signature | Select-String 'certificate SHA-1 digest: ([0-9a-f]{40})$').Matches
    if (!$fingerprint) { throw 'Missing signing certificate fingerprint.' }
    $sha1 = $fingerprint[0].Groups[1].Value.ToUpperInvariant() -replace '(..)(?=.)', '$1:'
    Write-Output "Verified APK: $apk"
    Write-Output "Architecture: $Architecture"
    Write-Output "Google Cloud Android package: $package"
    Write-Output "Certificate SHA-1: $sha1"
} finally {
    $env:JAVA_HOME = $originalJava
    $env:ANDROID_HOME = $originalAndroid
    $env:NODE_ENV = $originalMode
}
