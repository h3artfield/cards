# Fast release for the live store (buyback-web-staging).
# Commit the application first. This script tests, pushes, builds that commit,
# checks a zero-traffic revision, then moves traffic. A failed check leaves
# the current revision serving customers.
param(
  [string]$ImageTag,
  [string]$ProtectedAuthorization
)
$ErrorActionPreference = "Stop"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$project = "trading-card-buyback-dev"
$region = "us-central1"
$service = "buyback-web-staging"
$imageRepo = "us-central1-docker.pkg.dev/$project/buyback/buyback-web-staging"
$baselineFile = Join-Path $PSScriptRoot "production-source.txt"
$protectedPhrase = "I authorize a protected production release"
$protectedPrefixes = @(
  "web/src/lib/shopify/",
  "web/src/app/api/admin/shopify/",
  "web/src/app/api/stripe/",
  "web/src/lib/stripe",
  "web/src/lib/auth/",
  "web/src/lib/admin-auth",
  "web/src/lib/customer-auth",
  "web/src/lib/inventory/manual-add.ts",
  "web/src/lib/inventory/card-link-key"
)

function Test-ProtectedPath([string]$Path) {
  $normalized = $Path.Replace("\", "/")
  foreach ($prefix in $protectedPrefixes) {
    if ($normalized.StartsWith($prefix)) { return $true }
  }
  return $normalized -match "migration"
}

Push-Location $repo
try {
  $porcelain = @(git status --porcelain --untracked-files=normal)
  $dirty = @($porcelain | Where-Object { $_ -notmatch '^\?\? \.worktrees/' })
  if ($dirty.Count -gt 0) {
    throw @"
Refusing fast release. Commit the application changes before running this script.
$($dirty -join "`n")
"@
  }

  $baseline = (Get-Content $baselineFile -TotalCount 1).Trim()
  if ($baseline -notmatch "^[0-9a-f]{40}$") { throw "production-source.txt does not contain a commit." }
  git merge-base --is-ancestor $baseline HEAD
  if ($LASTEXITCODE -ne 0) {
    throw "Refusing fast release. HEAD does not contain the production source $baseline."
  }

  $changed = @(git diff --name-only "$baseline..HEAD")
  $protected = @($changed | Where-Object { Test-ProtectedPath $_ })
  if ($protected.Count -gt 0 -and $ProtectedAuthorization -ne $protectedPhrase) {
    throw @"
Refusing fast release. These files need the protected release phrase before a production build:
$($protected -join "`n")
"@
  }

  Push-Location (Join-Path $repo "web")
  try {
    npx --yes tsx scripts/test-shelf-row-edit.ts
    if ($LASTEXITCODE -ne 0) { throw "Shelf tests failed. Production was not changed." }
    npx --yes tsx scripts/test-magic-news.ts
    if ($LASTEXITCODE -ne 0) { throw "News tests failed. Production was not changed." }
  } finally {
    Pop-Location
  }

  $branch = (git rev-parse --abbrev-ref HEAD).Trim()
  if (-not $branch -or $branch -eq "HEAD") { throw "Refusing fast release from a detached HEAD." }
  $env:GIT_TERMINAL_PROMPT = "0"
  git fetch origin $branch
  if ($LASTEXITCODE -ne 0) { throw "Could not fetch origin/$branch." }
  git push origin "HEAD:$branch"
  if ($LASTEXITCODE -ne 0) { throw "Push failed. Production was not changed." }
  $built = (git rev-parse HEAD).Trim()
  $remote = (git rev-parse "origin/$branch").Trim()
  if ($built -ne $remote) { throw "origin/$branch is $remote after the push, not $built." }

  if (-not $ImageTag) { $ImageTag = "rc-phase5-" + (Get-Date).ToUniversalTime().ToString("yyyyMMddHHmmss") }
  & (Join-Path $PSScriptRoot "build-release-candidate-no-traffic.ps1") -ImageTag $ImageTag
  if ($LASTEXITCODE -ne 0) { throw "Cloud Build failed. The live revision was left in place." }

  $digest = (gcloud artifacts docker images describe "${imageRepo}:$ImageTag" --project=$project --format="value(image_summary.digest)").Trim()
  if ($digest -notmatch "^sha256:[a-f0-9]{64}$") { throw "Could not resolve the image digest. Traffic was not moved." }
  $image = "${imageRepo}@$digest"

  $created = gcloud run services update $service --image=$image --region=$region --project=$project --no-traffic --format="value(status.latestCreatedRevisionName)" --quiet | Out-String
  $revision = [regex]::Match($created, "buyback-web-staging-\d{5}-[a-z0-9]+").Value
  if (-not $revision) {
    throw "The new revision name was not recognized. Traffic was not moved."
  }
  gcloud run services update-traffic $service --region=$region --project=$project --update-tags="next=$revision" --quiet
  if ($LASTEXITCODE -ne 0) { throw "Could not tag the candidate. Traffic was not moved." }

  $base = "https://next---buyback-web-staging-rrogeqxyea-uc.a.run.app"
  foreach ($path in @("/api/health/warmup", "/", "/admin", "/admin/inventory", "/admin/news", "/s/the-game-lodge/news", "/orders")) {
    $code = curl.exe -s -o NUL -w "%{http_code}" --max-time 60 "$base$path"
    if ($code -ne "200") {
      throw "Candidate $path returned $code. Live traffic was left on the current revision."
    }
    Write-Output "candidate $path 200"
  }

  gcloud run services update-traffic $service --region=$region --project=$project --to-revisions="$revision=100" --quiet
  if ($LASTEXITCODE -ne 0) { throw "Traffic promotion failed. Check the service before assuming the new revision is live." }

  gcloud artifacts docker tags add $image "${imageRepo}:latest" --project=$project --quiet
  if ($LASTEXITCODE -ne 0) { throw "Traffic is on $revision, but tagging :latest failed." }

  Set-Content -Path $baselineFile -Value $built -Encoding ascii
  git add -- "scripts/workflows/production-source.txt"
  git commit -m "Record the source now serving production revision $revision."
  if ($LASTEXITCODE -ne 0) { throw "Production is on $revision, but the baseline commit failed." }
  git push origin "HEAD:$branch"
  if ($LASTEXITCODE -ne 0) { throw "Production is on $revision, but pushing the baseline pointer failed." }

  Write-Output "revision=$revision"
  Write-Output "source=$built"
  Write-Output "digest=$digest"
  Write-Output "image=$ImageTag"
} finally {
  Pop-Location
}
