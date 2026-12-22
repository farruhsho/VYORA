<#
.SYNOPSIS
  Makes the Android upload key of the app once, and writes apps/mobile/android/key.properties (git-ignored).

.DESCRIPTION
  Run it yourself, in PowerShell, on your own computer:

      powershell -ExecutionPolicy Bypass -File tools\create-upload-key.ps1

  It asks for a password (typed hidden) and for the name to put into the certificate, then:
    1. makes the keystore with keytool (RSA 4096, valid about 27 years) OUTSIDE the repository,
       by default %USERPROFILE%\.dastovia\upload-keystore.jks;
    2. writes apps/mobile/android/key.properties, which Gradle reads for release builds (never commit it);
    3. prints the SHA-1 and SHA-256 fingerprints of the upload key.

  Google Play App Signing keeps the real app signing key; this one only proves uploads are yours. Store the keystore file
  and the password in a password manager AND a second safe place. If they are lost, Play Console support can reset the
  upload key, but it takes days. Nothing here is sent anywhere.
#>
[CmdletBinding()]
param(
  [string]$KeystorePath = (Join-Path $env:USERPROFILE '.dastovia\upload-keystore.jks'),
  [string]$Alias = 'upload'
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$properties = Join-Path $repo 'apps\mobile\android\key.properties'

function Find-Keytool {
  $candidates = @()
  if ($env:JAVA_HOME) { $candidates += (Join-Path $env:JAVA_HOME 'bin\keytool.exe') }
  $candidates += @(
    "$env:ProgramFiles\Android\Android Studio\jbr\bin\keytool.exe",
    "$env:LOCALAPPDATA\Programs\Android Studio\jbr\bin\keytool.exe"
  )
  foreach ($candidate in $candidates) { if (Test-Path $candidate) { return $candidate } }
  $onPath = Get-Command keytool -ErrorAction SilentlyContinue
  if ($onPath) { return $onPath.Source }
  throw 'keytool was not found. Install Android Studio (it brings a JDK) or set JAVA_HOME, then run this again.'
}

if (Test-Path $properties) {
  throw "$properties already exists. An app keeps ONE upload key: remove that file only if you really mean to replace the key."
}
if (Test-Path $KeystorePath) {
  throw "$KeystorePath already exists. Use another -KeystorePath, or point key.properties at the existing keystore by hand."
}
$repoFull = [IO.Path]::GetFullPath($repo)
if ([IO.Path]::GetFullPath($KeystorePath).StartsWith($repoFull, [StringComparison]::OrdinalIgnoreCase)) {
  throw 'The keystore must live outside the repository, so that it can never be committed.'
}

$keytool = Find-Keytool
Write-Host "keytool: $keytool"
Write-Host "Keystore: $KeystorePath"
Write-Host ''

$first = Read-Host -AsSecureString 'Password for the upload key (at least 12 characters)'
$second = Read-Host -AsSecureString 'The same password again'
$plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($first))
$again = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($second))
if ($plain -ne $again) { throw 'The passwords differ.' }
if ($plain.Length -lt 12) { throw 'Use at least 12 characters.' }
if ($plain -match '[\\\r\n]') { throw 'Do not use a backslash or a line break in the password.' }
# Gradle reads key.properties as ISO-8859-1 (java.util.Properties): a Cyrillic or other non-Latin letter would come back
# changed, and signing would fail with "Keystore was tampered with, or password was incorrect". Latin letters, digits and
# the usual symbols only. Properties also drops spaces at the start of a value.
if ($plain -cmatch '[^\x20-\x7E]') { throw 'Use only Latin letters, digits and symbols in the password (no Cyrillic letters).' }
if ($plain -ne $plain.Trim()) { throw 'Do not start or end the password with a space.' }

$name = Read-Host 'Name for the certificate (your name or the company), e.g. Farruh Developer'
$country = Read-Host 'Two-letter country code, e.g. KG'
if ($country -notmatch '^[A-Za-z]{2}$') { throw 'The country code has two letters.' }
$dname = "CN=$($name -replace '[,=+]', ' '), C=$($country.ToUpper())"

New-Item -ItemType Directory -Force -Path (Split-Path -Parent $KeystorePath) | Out-Null
# The password goes to keytool through an environment variable of this process only, never on the command line.
$env:DASTOVIA_UPLOAD_KEY_PASSWORD = $plain
try {
  & $keytool -genkeypair -v -storetype PKCS12 -keystore $KeystorePath -alias $Alias -keyalg RSA -keysize 4096 `
    -validity 10000 -dname $dname -storepass:env DASTOVIA_UPLOAD_KEY_PASSWORD -keypass:env DASTOVIA_UPLOAD_KEY_PASSWORD
  if ($LASTEXITCODE -ne 0) { throw "keytool failed ($LASTEXITCODE)." }

  # The keystore path can hold non-Latin letters (a Cyrillic user name): written as \uXXXX, the way Properties reads them.
  $store = ([IO.Path]::GetFullPath($KeystorePath)) -replace '\\', '/'
  $store = -join ($store.ToCharArray() | ForEach-Object { if ([int]$_ -gt 0x7E) { '\u{0:x4}' -f [int]$_ } else { $_ } })
  $content = @(
    '# Made by tools/create-upload-key.ps1. Never commit or share this file.',
    "storeFile=$store",
    "storePassword=$plain",
    "keyAlias=$Alias",
    "keyPassword=$plain"
  ) -join "`n"
  [IO.File]::WriteAllText($properties, "$content`n", [Text.Encoding]::ASCII)

  Write-Host ''
  Write-Host 'Fingerprints of the upload key (for the Google sign-in Android client of the upload build):'
  & $keytool -list -v -keystore $KeystorePath -alias $Alias -storepass:env DASTOVIA_UPLOAD_KEY_PASSWORD |
    Select-String -Pattern 'SHA1:|SHA256:'
}
finally {
  Remove-Item Env:\DASTOVIA_UPLOAD_KEY_PASSWORD -ErrorAction SilentlyContinue
  $plain = $null
  $again = $null
}

Write-Host ''
Write-Host "Done. Wrote $properties (git-ignored)."
Write-Host 'Back up the keystore file and the password now. Then: cd apps/mobile; flutter build appbundle --release --flavor prod'
Write-Host 'Note: the app id com.dastovia.app can never change after the first upload to Google Play.'
