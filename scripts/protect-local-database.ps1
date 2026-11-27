# Run once as Administrator. Protect only NustVerse's configured local TCP ports.
# Docker Desktop may ignore the custom network's localhost binding default.
$ErrorActionPreference = 'Stop'
$ruleName = 'NustVerse-Local-Supabase-Block-Remote'
$remoteAddresses = @(
    '0.0.0.0-126.255.255.255',
    '128.0.0.0-255.255.255.255',
    '::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff'
)

if (Get-NetFirewallProfile | Where-Object { -not $_.Enabled }) {
    throw 'All Windows firewall profiles must be enabled before applying this protection.'
}

$existing = Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue
if ($existing) {
    Set-NetFirewallRule -Name $ruleName -Enabled True -Direction Inbound -Action Block `
        -Profile Any -Protocol TCP -LocalPort '54321-54324' -RemoteAddress $remoteAddresses | Out-Null
} else {
    New-NetFirewallRule -Name $ruleName -DisplayName 'NustVerse local Supabase: block remote access' `
        -Description 'Blocks non-loopback access to the NustVerse local API, PostgreSQL, Studio, and test inbox.' `
        -Enabled True -Direction Inbound -Action Block -Profile Any -Protocol TCP `
        -LocalPort '54321-54324' -RemoteAddress $remoteAddresses | Out-Null
}
Write-Output 'NustVerse local database firewall rule installed.'
