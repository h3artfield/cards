# Local tests only. Does not call gcloud and does not read or write the live store.
$ErrorActionPreference = "Stop"
$web = Join-Path $PSScriptRoot "..\..\web"
Push-Location $web
try {
  npx --yes tsx scripts/test-collectible-variant.ts
  if ($LASTEXITCODE -ne 0) { throw "collectible variant tests failed" }
  npx --yes tsx scripts/test-variant-identity.ts
  if ($LASTEXITCODE -ne 0) { throw "variant identity tests failed" }
} finally {
  Pop-Location
}
Write-Host "Local variant tests passed. The distributed Firestore test stays disabled unless FIRESTORE_EMULATOR_HOST points at a local emulator."
