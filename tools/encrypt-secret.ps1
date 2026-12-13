<#
.SYNOPSIS
  Create the Fernet key and encrypted values (*_ENC) for docker-compose.yml, on Windows,
  with built-in .NET only. Output is compatible with backend/docker-secrets.py
  (Python "cryptography" Fernet: AES-128-CBC + HMAC-SHA256).

.EXAMPLE
  # 1) once: create a key file (keep it private; never commit it)
  .\tools\encrypt-secret.ps1 -KeyFile "$HOME\Documents\NAYAK-DEPLOYMENT-KEYS\nayak.key" -NewKey

.EXAMPLE
  # 2) encrypt a value: you are prompted (input hidden); the token goes to -OutFile
  .\tools\encrypt-secret.ps1 -KeyFile "$HOME\Documents\NAYAK-DEPLOYMENT-KEYS\nayak.key" -OutFile "$HOME\Documents\NAYAK-DEPLOYMENT-KEYS\gemini.token"

.NOTES
  Put the token into e.g. GEMINI_API_KEY_ENC in docker-compose.yml and copy the key file to
  ./secrets/nayak.key on the server. Encryption protects the compose file and backups only;
  whoever controls the server can read the key and the decrypted value.
#>
param(
    [Parameter(Mandatory = $true)][string]$KeyFile,
    [switch]$NewKey,
    [string]$OutFile,
    [string]$InputFile,  # optional: read the value from a file instead of the hidden prompt (automation/tests)
    [switch]$Visible     # optional: show the typed/pasted value on screen (your screen only; nothing is saved)
)
$ErrorActionPreference = 'Stop'

function ConvertTo-B64Url([byte[]]$Bytes) { [Convert]::ToBase64String($Bytes).Replace('+', '-').Replace('/', '_') }
function ConvertFrom-B64Url([string]$Text) {
    $s = $Text.Trim().Replace('-', '+').Replace('_', '/')
    switch ($s.Length % 4) { 2 { $s += '==' } 3 { $s += '=' } }
    [Convert]::FromBase64String($s)
}
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()

if ($NewKey) {
    if (Test-Path -LiteralPath $KeyFile) { throw "$KeyFile already exists; refusing to overwrite" }
    $dir = Split-Path -Parent $KeyFile
    if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
    $k = New-Object byte[] 32; $rng.GetBytes($k)
    [IO.File]::WriteAllText($KeyFile, (ConvertTo-B64Url $k))      # urlsafe base64 with padding, like Fernet.generate_key()
    Write-Host "Key written to $KeyFile (keep it private; never commit it)"
    return
}

$key = ConvertFrom-B64Url ([IO.File]::ReadAllText($KeyFile))
if ($key.Length -ne 32) { throw "$KeyFile is not a valid Fernet key" }
[byte[]]$signKey = $key[0..15]
[byte[]]$encKey  = $key[16..31]

if ($InputFile) {
    $plain = [IO.File]::ReadAllText($InputFile).TrimEnd("`r", "`n")
} elseif ($Visible) {
    $plain = (Read-Host 'Value to encrypt (visible)').Trim()
} else {
    $secure = Read-Host -AsSecureString 'Value to encrypt (input hidden)'
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}
if ([string]::IsNullOrEmpty($plain)) { throw 'empty value' }
$pt = [Text.Encoding]::UTF8.GetBytes($plain); $plain = $null

$iv = New-Object byte[] 16; $rng.GetBytes($iv)
$aes = [Security.Cryptography.Aes]::Create()
$aes.Mode = [Security.Cryptography.CipherMode]::CBC
$aes.Padding = [Security.Cryptography.PaddingMode]::PKCS7
$aes.Key = $encKey; $aes.IV = $iv
$ct = $aes.CreateEncryptor().TransformFinalBlock($pt, 0, $pt.Length)
[Array]::Clear($pt, 0, $pt.Length)

$ts = [BitConverter]::GetBytes([Int64][DateTimeOffset]::UtcNow.ToUnixTimeSeconds())
if ([BitConverter]::IsLittleEndian) { [Array]::Reverse($ts) }
[byte[]]$body = @([byte]0x80) + $ts + $iv + $ct
$hmac = New-Object Security.Cryptography.HMACSHA256 -ArgumentList (, $signKey)
[byte[]]$token = $body + $hmac.ComputeHash($body)
$out = ConvertTo-B64Url $token

if ($OutFile) {
    [IO.File]::WriteAllText($OutFile, $out)
    Write-Host "Encrypted token written to $OutFile"
} else {
    $out
}
