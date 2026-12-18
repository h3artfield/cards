# Magic news refresh at noon and 6pm, America/Chicago.
# Run this only after the news route is deployed. It creates a Cloud Scheduler job.
# Usage: powershell -ExecutionPolicy Bypass -File scripts\schedule-magic-news.ps1

# Add -SpikeAlerts to configure only the independent five-minute Wizards check.
param([switch]$SpikeAlerts)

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


if ($SpikeAlerts) {
  # Keep the existing full digest schedule. This independent job polls only the
  # official article index and never calls the briefing or poster generators.
  $parent = "projects/$PROJECT_ID/locations/$REGION"
  $jobId = "magic-news-spikes"
  $job = "$parent/jobs/$jobId"
  $api = "https://cloudscheduler.googleapis.com/v1"
  $secret = gcloud secrets versions access latest --secret=CRON_SECRET --project=$PROJECT_ID 2>$null
  if ($LASTEXITCODE -ne 0 -or -not $secret) { throw "Could not read the server cron secret." }
  $access = gcloud auth print-access-token --project=$PROJECT_ID 2>$null
  if ($LASTEXITCODE -ne 0 -or -not $access) { throw "Could not authenticate to Scheduler." }
  $auth = @{Authorization = "Bearer $($access.Trim())"}
  $body = @{
    name = $job
    schedule = "*/5 * * * *"
    timeZone = $TIME_ZONE
    attemptDeadline = "180s"
    httpTarget = @{
      uri = "$($URI)?spikes=1"
      httpMethod = "POST"
      headers = @{"Content-Type" = "application/json"; "x-cron-secret" = $secret.Trim()}
    }
  } | ConvertTo-Json -Depth 5 -Compress
  # Use the REST API to keep the cron secret out of command arguments and output.
  $exists = $true
  try {
    $null = Invoke-RestMethod -Method Get -Uri "$api/$job" -Headers $auth -ErrorAction Stop
  } catch {
    if ([int]$_.Exception.Response.StatusCode -ne 404) { throw "Cannot inspect Scheduler job." }
    $exists = $false
  }
  try {
    if ($exists) {
      $null = Invoke-RestMethod -Method Patch -Uri "$api/$($job)?updateMask=schedule,timeZone,attemptDeadline,httpTarget" -Headers $auth -ContentType "application/json" -Body $body -ErrorAction Stop
    } else {
      $null = Invoke-RestMethod -Method Post -Uri "$api/$parent/jobs" -Headers $auth -ContentType "application/json" -Body $body -ErrorAction Stop
    }
  } catch {
    throw "Wizards spike scheduler update failed. Verify Cloud Scheduler access and the cron secret."
  }
  Write-Host "Configured $jobId every five minutes. Check its enabled state in Cloud Scheduler."
  return
}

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
