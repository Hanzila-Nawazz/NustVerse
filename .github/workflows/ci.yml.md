# `.github/workflows/ci.yml`

## Pull-request gates
Trigger pull_request and approved branch pushes, never deploy or push main. Read-only contents permission.
One sequential job for laptop-equivalent checks; actions pinned to reviewed immutable commits when generated,
Node22.12+ and Go1.24. No hosted credentials. Repo root npm package remains Supabase CLI tooling.
Steps: npm ci in frontend, npm run lint, npm run typecheck, npm run test:coverage, npm run build.
API Vitest coverage lines/statements/functions/branches>=60 with all src route/domain/library code included.
Then for services/pkg, file-check-worker, notification-worker in that order: GOWORK=off go mod verify,
go build ./... && go vet ./... && go test ./..., go test -coverprofile=coverage.out ./...;
read go tool cover -func total and fail each worker independently below 60%; shared package coverage reported.
Go lint = gofmt -l must be empty plus go vet; no unapproved golangci dependency. Retained worker test notes
also generate scanner/repository/mailer tests, no count inflation from excluding untested files.
Local integration test job is opt-in for disposable Docker/loopback only; no hosted Supabase, SMTP or storage.
Report skipped integration explicitly. Validate endpoint/OpenAPI/SQL parity and API-only route manifest.
No UI/browser tests, no remote deployment. Build Docker images only as separately requested validation,
serially with disk check and docker image prune -f after builds; never docker system prune --volumes.
Current phase: Markdown-only, CI is a future executable blueprint, not a claimed passing pipeline.

## Worker phase CI
The focused executable go-workers.yml runs scripts/check-go-workers.sh for pkg and both workers sequentially,
with immutable checkout/setup-go action commits, read-only contents and no deployment. Manual local Docker
integration is optional via workflow_dispatch. The full ci.yml API checks remain blueprinted until frontend exists.
