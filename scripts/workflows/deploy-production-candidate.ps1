# Deploy one digest to the live service without routing customer traffic.
# Requires the confirmation phrase. This file does not call gcloud when imported or listed.
param(
  [Parameter(Mandatory = $true)][string]$ImageDigest,
  [Parameter(Mandatory = $true)][string]$Authorization
)
$ErrorActionPreference = "Stop"
if ($Authorization -ne "I authorize a no-traffic production deploy") {
  throw "Missing production authorization. This script does not deploy."
}
if ($ImageDigest -notmatch "@sha256:[a-f0-9]{64}$") { throw "ImageDigest must include a sha256 digest." }
throw "No-traffic production deploy is implemented only after a separate explicit approval. Refusing to call gcloud."
