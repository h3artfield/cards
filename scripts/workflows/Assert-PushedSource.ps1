# Production images are built only from a commit that is already on the remote branch.
# Order: Develop, Test, Commit, Push, Build from that commit, Deploy with zero traffic, Verify, Promote.
# Dot-source this file, then call Assert-PushedProductionSource.

function Assert-PushedProductionSource {
  param([Parameter(Mandatory = $true)][string]$RepoRoot)
  $root = (Resolve-Path $RepoRoot).Path
  Push-Location $root
  try {
    $porcelain = @(git status --porcelain --untracked-files=normal)
    $dirty = @($porcelain | Where-Object { $_ -notmatch '^\?\? \.worktrees/' })
    if ($dirty.Count -gt 0) {
      throw @"
Refusing production build. The working tree has changes that are not committed.
Commit them and push to the remote branch before building.
$($dirty -join "`n")
"@
    }
    $branch = (git rev-parse --abbrev-ref HEAD).Trim()
    if (-not $branch -or $branch -eq "HEAD") {
      throw "Refusing production build. Checkout the branch that tracks the remote, then push it."
    }
    $previousPrompt = $env:GIT_TERMINAL_PROMPT
    $env:GIT_TERMINAL_PROMPT = "0"
    try {
      git fetch origin $branch
    } finally {
      if ($null -eq $previousPrompt) { Remove-Item Env:GIT_TERMINAL_PROMPT -ErrorAction SilentlyContinue }
      else { $env:GIT_TERMINAL_PROMPT = $previousPrompt }
    }
    if ($LASTEXITCODE -ne 0) {
      throw "Refusing production build. Could not fetch origin/$branch, so the commit is not confirmed as pushed."
    }
    $local = (git rev-parse HEAD).Trim()
    $remote = (git rev-parse "origin/$branch").Trim()
    if ($local -ne $remote) {
      throw "Refusing production build. $branch is $local and origin/$branch is $remote. Push this commit before building."
    }
  } finally {
    Pop-Location
  }
}
