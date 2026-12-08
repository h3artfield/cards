# Route live traffic to one already-validated revision.
param(
  [Parameter(Mandatory = $true)][string]$Revision,
  [Parameter(Mandatory = $true)][string]$Authorization
)
$ErrorActionPreference = "Stop"
if ($Authorization -ne "I authorize production traffic") { throw "Missing production traffic authorization." }
if ($Revision -notmatch "^buyback-web-staging-\d{5}-[a-z0-9]+$") { throw "Revision must be a buyback-web-staging revision name." }
throw "Traffic promotion is not executed from this workflow until a separate explicit approval. Live traffic stays where it is."
