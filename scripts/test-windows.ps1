$ErrorActionPreference = 'Stop'
$destination = Join-Path $env:RUNNER_TEMP 'ProtoFlow'
$installer = (Resolve-Path '.local/installers/ProtoFlow-Studio-Setup.exe').Path
$installed = Join-Path $destination 'ProtoFlow Studio.exe'

function Assert-ProtoFlowSignature([string]$Path) {
    if (-not $env:PF_RELEASE_TAG) { return }
    $signature = Get-AuthenticodeSignature -FilePath $Path
    if ($signature.Status -ne 'Valid' -or -not $signature.TimeStamperCertificate -or
        $env:WINDOWS_SIGNER -notmatch '^[0-9a-fA-F]{40}$' -or
        $signature.SignerCertificate.Thumbprint -ne $env:WINDOWS_SIGNER) {
        throw 'Invalid publisher, timestamp or Authenticode signature'
    }
}
Assert-ProtoFlowSignature $installer
if (Test-Path $destination) { throw 'Expected a clean installation' }
$result = Start-Process -FilePath $installer -ArgumentList '/S',"/D=$destination" -Wait -PassThru
if ($result.ExitCode -ne 0) { throw 'Installer failed' }
Assert-ProtoFlowSignature $installed
node scripts/desktop-isolation.mjs "$installed"
if ($LASTEXITCODE -ne 0) { throw 'Installed app did not pass' }
node --import tsx scripts/desktop-contracts.mjs "$installed"
if ($LASTEXITCODE -ne 0) { throw 'Installed app interface checks failed' }
$digest = (Get-FileHash $installer -Algorithm SHA256).Hash.ToLowerInvariant()
"digest=$digest" >> $env:GITHUB_OUTPUT
