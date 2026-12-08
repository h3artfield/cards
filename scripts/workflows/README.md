# Release workflow

`buyback-web-staging` in project `trading-card-buyback-dev` is the operating store. These scripts do not deploy it.

1. `build-candidate.ps1` builds an immutable image in a development project. It refuses the live project and the `:latest` tag.
2. `run-automated-tests.ps1` runs the local variant tests. It does not start Cloud Build.
3. `deploy-dev.ps1` deploys that image to a development Cloud Run service with `--no-traffic`. It refuses the live project and the live service name.
4. Integration and regression tests run against the development URL after a separate traffic approval on that development service.
5. A production release candidate is the image digest printed by the development build. It is not retagged `:latest` on the live registry.
6. `deploy-production-candidate.ps1` deploys a digest to the live service with `--no-traffic`. It does not route customers to it.
7. `promote-production.ps1` sends live traffic to one named revision after the confirmation phrase.
8. `rollback-production.ps1` sends live traffic back to one named revision after the same phrase.

None of these scripts is run as part of creating them. The live deploy scripts now refuse to build or route traffic unless `-ConfirmProductionTraffic` is passed.
