# Build one immutable image in the live project's registry.
# Does not deploy Cloud Run, does not update traffic, and does not tag :latest.
param(
  [Parameter(Mandatory = $true)][string]$ImageTag,
  [string]$RepoRoot,
  [string]$EnvFile
)
$ErrorActionPreference = "Stop"
if ($ImageTag -eq "latest" -or $ImageTag -notmatch "^rc-phase5-[a-z0-9]+$") {
  throw "Refusing image tag. Use an rc-phase5 identifier, never latest."
}
$repo = if ($RepoRoot) { (Resolve-Path $RepoRoot).Path } else { (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path }
. (Join-Path $PSScriptRoot "Assert-PushedSource.ps1")
Assert-PushedProductionSource -RepoRoot $repo
$image = "us-central1-docker.pkg.dev/trading-card-buyback-dev/buyback/buyback-web-staging:$ImageTag"
$envFile = if ($EnvFile) { $EnvFile } else { Join-Path $PSScriptRoot "..\..\web\.env.local" }
function Get-EnvValue([string]$Name) {
  foreach ($line in Get-Content $envFile) {
    if ($line -match "^$Name=(.*)$") { return $Matches[1].Trim().Trim('"') }
  }
  throw "Missing $Name"
}
$subs = @(
  "_IMAGE=$image",
  "_FB_API_KEY=$(Get-EnvValue 'NEXT_PUBLIC_FIREBASE_API_KEY')",
  "_FB_AUTH_DOMAIN=$(Get-EnvValue 'NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN')",
  "_FB_PROJECT_ID=$(Get-EnvValue 'NEXT_PUBLIC_FIREBASE_PROJECT_ID')",
  "_FB_BUCKET=$(Get-EnvValue 'NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET')",
  "_FB_SENDER=$(Get-EnvValue 'NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID')",
  "_FB_APP_ID=$(Get-EnvValue 'NEXT_PUBLIC_FIREBASE_APP_ID')",
  "_APP_URL=https://buyback-web-staging-rrogeqxyea-uc.a.run.app",
  "_PROFESSOR_SOL_DIRECTED_GUI_ENABLED=true"
) -join ","
$log = Join-Path $env:TEMP "phase5-candidate-build.log"
function Submit-Candidate {
  Push-Location $repo
  try {
    cmd /c "gcloud builds submit . --project=trading-card-buyback-dev --config=scripts/cloudbuild-web-candidate.yaml --substitutions=$subs > `"$log`" 2>&1"
    return $LASTEXITCODE
  } finally {
    Pop-Location
  }
}
$code = Submit-Candidate
if ($code -ne 0) {
  $text = Get-Content $log -Raw -ErrorAction SilentlyContinue
  if ($text -match "Cannot read properties of null \(reading '1'\)") {
    $code = Submit-Candidate
  }
}
$build = Select-String -Path $log -Pattern "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}" | Select-Object -First 1
Write-Output "exit=$code"
Write-Output "build=$($build.Matches.Value)"
Write-Output "image=$image"
if ($code -ne 0) { exit $code }
