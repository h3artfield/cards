# Deploy a digest to an isolated development Cloud Run service without routing traffic.
param(
  [Parameter(Mandatory = $true)][string]$DevProjectId,
  [Parameter(Mandatory = $true)][string]$DevService,
  [Parameter(Mandatory = $true)][string]$ImageDigest
)
$ErrorActionPreference = "Stop"
if ($DevProjectId -eq "trading-card-buyback-dev") { throw "Refusing to deploy into the live store project." }
if ($DevService -eq "buyback-web-staging") { throw "Refusing to deploy the live store service." }
if ($ImageDigest -notmatch "@sha256:[a-f0-9]{64}$") { throw "ImageDigest must be an image reference with a sha256 digest." }
Write-Host "Development deploy command, not executed:"
Write-Host "gcloud run deploy $DevService --project=$DevProjectId --image=$ImageDigest --no-traffic --region=us-central1"
exit 0
