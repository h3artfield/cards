# Build an immutable candidate image in a development project.
# Does not deploy Cloud Run and does not tag :latest.
param(
  [Parameter(Mandatory = $true)][string]$DevProjectId,
  [Parameter(Mandatory = $true)][string]$ImageTag
)
$ErrorActionPreference = "Stop"
if ($DevProjectId -eq "trading-card-buyback-dev") {
  throw "Refusing to build in the live store project trading-card-buyback-dev."
}
if ($ImageTag -eq "latest" -or $ImageTag -notmatch "^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$") {
  throw "ImageTag must be an immutable identifier, not latest."
}
Write-Host "Candidate build is not executed by this repository against the live store."
Write-Host "When a development project exists, submit scripts/cloudbuild-web-candidate.yaml with _IMAGE_TAG=$ImageTag in project $DevProjectId."
Write-Host "Record the image digest from that build. Do not deploy buyback-web-staging."
exit 0
