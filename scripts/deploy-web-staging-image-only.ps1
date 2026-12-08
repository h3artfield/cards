# Deploy the already-built buyback-web-staging:latest image (skips Cloud Build).
# This routes live store traffic. It is not a development deploy.
param(
  [switch]$ConfirmProductionTraffic
)
$ErrorActionPreference = "Stop"
if (-not $ConfirmProductionTraffic) {
  throw "buyback-web-staging is the live store. Re-run with -ConfirmProductionTraffic only after an explicit production release approval."
}
$PROJECT_ID = "trading-card-buyback-dev"
$REGION = "us-central1"
$WEB_SERVICE = "buyback-web-staging"
$GRADING_URL = "https://grading-service-staging-rrogeqxyea-uc.a.run.app"
$ENV_FILE = Join-Path $PSScriptRoot "..\web\.env.local"

function Get-EnvValue([string]$Name) {
  foreach ($line in Get-Content $ENV_FILE) {
    if ($line -match "^$Name=(.*)$") { return $Matches[1].Trim() }
  }
  return ""
}

function Test-SecretEnabled([string]$Name) {
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  $enabled = gcloud secrets versions list $Name --project=$PROJECT_ID --filter="state=ENABLED" --format="value(name)" 2>$null
  $ErrorActionPreference = $prevEap
  return ($LASTEXITCODE -eq 0 -and $enabled)
}

$mounts = @()
foreach ($name in @(
  "OPENAI_API_KEY", "ADMIN_SESSION_SECRET", "CUSTOMER_SESSION_SECRET",
  "CHALLENGER_HANDOFF_SECRET", "CHALLENGER_API_SECRET",
  "POKEMON_TCG_API_KEY", "PRICECHARTING_API_KEY", "RESEND_API_KEY",
  "EBAY_CLIENT_ID", "EBAY_CLIENT_SECRET", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET",
  "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "JUSTTCG_API_KEY", "CRON_SECRET"
)) {
  if (Test-SecretEnabled $name) { $mounts += "${name}=${name}:latest" }
}
$SECRET_MOUNT = ($mounts -join ",")
if (-not $SECRET_MOUNT) { throw "No secrets with enabled versions to mount" }

$WEB_URL = gcloud run services describe $WEB_SERVICE --region=$REGION --project=$PROJECT_ID --format="value(status.url)"
$googleOAuthReady = (Test-SecretEnabled "GOOGLE_CLIENT_ID") -and (Test-SecretEnabled "GOOGLE_CLIENT_SECRET")
$authGoogleEnabled = if ($googleOAuthReady) { "true" } else { "false" }
$fbProjectId = Get-EnvValue "NEXT_PUBLIC_FIREBASE_PROJECT_ID"
$fbBucket = Get-EnvValue "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET"
$envPath = Join-Path $env:TEMP "buyback-web-staging-env.yaml"
$googleRedirectLine = ""
if ($googleOAuthReady) {
  $googleRedirectLine = "GOOGLE_REDIRECT_URI: `"https://cardscanner9000.com/api/auth/google/callback`""
}

$envContent = @"
FIREBASE_PROJECT_ID: "$fbProjectId"
NEXT_PUBLIC_FIREBASE_PROJECT_ID: "$fbProjectId"
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "$fbBucket"
GRADING_SERVICE_URL: "$GRADING_URL"
REQUIRE_FIRESTORE: "true"
APP_URL: "$WEB_URL"
NEXT_PUBLIC_APP_URL: "$WEB_URL"
CARD_LINK_BASE_URL: "https://kiosk.thegamelodge.store"
CUSTOMER_EMAIL_VERIFICATION_ENABLED: "true"
CUSTOMER_GUEST_MODE_ENABLED: "false"
AUTH_APPLE_ENABLED: "false"
AUTH_GOOGLE_ENABLED: "$authGoogleEnabled"
$googleRedirectLine
CARD_FLOW_V2_EVIDENCE_ENABLED: "true"
CARD_FLOW_V2_IDENTITY_ENABLED: "true"
CARD_FLOW_V2_MARKET_ENABLED: "true"
CARD_FLOW_V2_AUDIT_ENABLED: "true"
CARD_FLOW_V2_STAFF_CONFIRMATION_ENABLED: "true"
CARD_FLOW_V2_OFFER_PREVIEW_ENABLED: "true"
CARD_FLOW_V2_OFFER_INFLUENCE: "true"
CARD_FLOW_V2_MARKET_MAX_SUSPECTS: "1"
CARD_FLOW_V2_MARKET_ENABLE_EBAY: "true"
CARD_FLOW_V2_MARKET_ENABLE_PRICECHARTING: "true"
CARD_FLOW_V2_MARKET_ENABLE_TCGPLAYER: "true"
EMAIL_FROM: "Card Scanner Reports <reports@cardscanner9000.com>"
PRICECHARTING_IMPORT_EMAIL_PROVIDER: "resend"
PRICECHARTING_IMPORT_EMAIL_TO: "h3artfield@gmail.com"
PRICECHARTING_IMPORT_EMAIL_FROM: "reports@cardscanner9000.com"
PRICECHARTING_IMPORT_EMAIL_FROM_NAME: "Card Scanner Reports"
ORDER_READY_CUSTOMER_EMAIL_ENABLED: "true"
ORDER_READY_CUSTOMER_EMAIL_START_AT: "2026-07-05T00:00:00.000Z"
ORDER_READY_CUSTOMER_EMAIL_FROM: "reports@cardscanner9000.com"
ORDER_READY_CUSTOMER_EMAIL_FROM_NAME: "Card Scanner Reports"
ORDER_PROCESSING_WORKER: "cloud_run_job"
CARD_PROCESSING_PIPELINE_MODE: "v2_primary"
V1_FULL_ANALYSIS_ON_SUBMIT: "false"
V1_PRICING_ON_SUBMIT: "false"
V1_ANALYSIS_ASYNC_ENABLED: "false"
CARD_PROCESSING_CONCURRENCY: "2"
ORDER_PROCESSING_JOB_NAME: "order-processing-job"
CLOUD_RUN_REGION: "us-central1"
OPENAI_REQUEST_TIMEOUT_MS: "180000"
ORDER_PROCESSING_STUCK_THRESHOLD_MS: "600000"
STRIPE_PRICE_ID_CARD_SCANNER_STORE_MONTHLY: "$(Get-EnvValue 'STRIPE_PRICE_ID_CARD_SCANNER_STORE_MONTHLY')"
MTG_RAG_ENABLED: "true"
CATALOG_COVERAGE_ADJUDICATION_ACCESS_TOKEN: "67238bc7e786d729ad413151c6924e91475006897b643caa"
PROFESSOR_SOL_DIRECTED_GUI_ENABLED: "true"
NEXT_PUBLIC_PROFESSOR_SOL_DIRECTED_GUI_ENABLED: "true"
PROFESSOR_SOL_DIRECTED_LIVE: "1"
PROFESSOR_SOL_DIRECTED_MODEL: "gpt-5.6-luna"
PROFESSOR_SOL_DIRECTED_REASONING_EFFORT: "high"
PROFESSOR_SOL_DIRECTED_BRACKET_ATTAINMENT_ENABLED: "false"
PROFESSOR_SOL_DIRECTED_BRACKET_CEILING_ENABLED: "true"
NODE_OPTIONS: "--max-old-space-size=6144"
CHALLENGER_PLAY_SITE_URL: "https://play.cardscanner9000.com"
STAFF_AGENT_MODEL: "gpt-5.4-mini"
STAFF_AGENT_DAILY_TURNS: "50"
"@
$envContent | Set-Content -Path $envPath -Encoding utf8

Write-Host "==> Deploy buyback-web-staging (prebuilt :latest)"
gcloud run deploy $WEB_SERVICE `
  --image="us-central1-docker.pkg.dev/$PROJECT_ID/buyback/buyback-web-staging:latest" `
  --region=$REGION `
  --project=$PROJECT_ID `
  --allow-unauthenticated `
  --port=8080 `
  --memory=8Gi `
  --cpu=2 `
  --min-instances=1 `
  --timeout=900 `
  --no-cpu-throttling `
  --startup-probe="httpGet.path=/api/health/warmup,httpGet.port=8080,initialDelaySeconds=0,timeoutSeconds=15,periodSeconds=15,failureThreshold=16" `
  --set-secrets=$SECRET_MOUNT `
  --env-vars-file=$envPath `
  --quiet

gcloud run services update-traffic $WEB_SERVICE --region=$REGION --project=$PROJECT_ID --to-latest --quiet
$rev = gcloud run services describe $WEB_SERVICE --region=$REGION --project=$PROJECT_ID --format="value(status.traffic[0].revisionName)"
Write-Host "DONE Web: $WEB_URL"
Write-Host "Revision: $rev"
