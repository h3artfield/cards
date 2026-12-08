# Route live traffic back to a previously validated revision.
param(
  [Parameter(Mandatory = $true)][string]$Revision,
  [Parameter(Mandatory = $true)][string]$Authorization
)
$ErrorActionPreference = "Stop"
if ($Authorization -ne "I authorize production traffic") { throw "Missing production traffic authorization." }
if ($Revision -notmatch "^buyback-web-staging-\d{5}-[a-z0-9]+$") { throw "Revision must be a buyback-web-staging revision name." }
Write-Host "When an approved rollback is requested, the command is:"
Write-Host "gcloud run services update-traffic buyback-web-staging --project trading-card-buyback-dev --region us-central1 --to-revisions $Revision=100"
throw "Rollback was not executed. Live traffic was not changed."
