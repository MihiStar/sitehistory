# Stores the SiteHistory password in .env, encrypted with Windows DPAPI.
# Only your Windows account on this PC can decrypt it. .env is never committed (see .gitignore).
#
#   powershell -ExecutionPolicy Bypass -File tools/set-password.ps1

$root = Split-Path -Parent $PSScriptRoot
$secure = Read-Host -AsSecureString 'SiteHistory password'
$blob = ConvertFrom-SecureString $secure
$envFile = Join-Path $root '.env'
$lines = @()
if (Test-Path $envFile) { $lines = @(Get-Content $envFile | Where-Object { $_ -notmatch '^SITEHISTORY_PASSWORD' }) }
$lines += "SITEHISTORY_PASSWORD_DPAPI=$blob"
Set-Content -Path $envFile -Value $lines -Encoding utf8
Write-Host "Saved the encrypted password to $envFile"
