# Magic news refresh at noon and 6pm, America/Chicago.
# Run this only after the news route is deployed. It creates a Cloud Scheduler job.
# Usage: powershell -ExecutionPolicy Bypass -File scripts\schedule-magic-news.ps1

$ErrorActionPreference = "Stop"
if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
  $PSNativeCommandUseErrorActionPreference = $false
}

$PROJECT_ID = "trading-card-buyback-dev"
$REGION = "us-central1"
$SCHEDULER_NAME = "magic-news"
$SCHEDULE = "0 12,18 * * *"
$TIME_ZONE = "America/Chicago"
$URI = "https://buyback-web-staging-rrogeqxyea-uc.a.run.app/api/cron/magic-news"
$ENV_FILE = Join-Path $PSScriptRoot "..\web\.env.local"

function Get-EnvValue([string]$Name) {
  if (-not (Test-Path $ENV_FILE)) { return $null }
  foreach ($line in Get-Content $ENV_FILE) {
    if ($line -match "^\s*$Name=(.*)$") {
      $val = $Matches[1].Trim()
      if ($val.StartsWith('"') -and $val.EndsWith('"')) { $val = $val.Substring(1, $val.Length - 2) }
      return $val
    }
  }
  return $null
}

$secret = Get-EnvValue "CRON_SECRET"
if (-not $secret) {
  $secret = gcloud secrets versions access latest --secret=CRON_SECRET --project=$PROJECT_ID
  if ($secret) { $secret = $secret.Trim() }
}
if (-not $secret) { throw "CRON_SECRET is not available" }

Write-Host "==> Cloud Scheduler $SCHEDULER_NAME ($SCHEDULE $TIME_ZONE)"
gcloud config set project $PROJECT_ID | Out-Null

$prevEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
gcloud scheduler jobs describe $SCHEDULER_NAME --location=$REGION --project=$PROJECT_ID 2>$null | Out-Null
$schedulerExists = $LASTEXITCODE -eq 0
$ErrorActionPreference = $prevEap

$header = "Content-Type=application/json,x-cron-secret=$secret"
$common = @(
  "--location=$REGION",
  "--project=$PROJECT_ID",
  "--schedule=$SCHEDULE",
  "--time-zone=$TIME_ZONE",
  "--uri=$URI",
  "--http-method=POST",
  "--attempt-deadline=180s",
  "--quiet"
)

if ($schedulerExists) {
  gcloud scheduler jobs update http $SCHEDULER_NAME @common --update-headers=$header | Out-Null
} else {
  gcloud scheduler jobs create http $SCHEDULER_NAME @common --headers=$header | Out-Null
}

if ($LASTEXITCODE -ne 0) { throw "Cloud Scheduler setup failed" }
Write-Host "Scheduled $SCHEDULER_NAME at $SCHEDULE $TIME_ZONE"
