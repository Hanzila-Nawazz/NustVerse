# NustVerse Blueprint Checklist

Each item `<path>` corresponds to a blueprint file at `<path>.md`.
Sources of truth: `AGENTS.md`, `PROJECT_CONTEXT.md`, `README.md`, `DATABASE_PROGRESS.md`, `docs/requirements/SRS.md`, `docs/database/*.md`, and `supabase/migrations/*.sql`.

## 1. Shared Go Package (`services/pkg`)
- [x] services/pkg/go.mod
- [x] services/pkg/config/config.go
- [x] services/pkg/db/postgres.go
- [x] services/pkg/middleware/auth.go
- [x] services/pkg/middleware/ratelimit.go
- [x] services/pkg/middleware/logging.go
- [x] services/pkg/httputil/response.go
- [x] services/pkg/storage/storage.go
- [x] services/pkg/storage/minio.go
- [x] services/pkg/storage/azureblob.go
- [x] services/pkg/events/nats.go
- [x] services/pkg/events/outbox.go
- [x] services/pkg/telemetry/health.go

## 2. Identity & Catalogue Service (`services/identity-catalogue`)
- [x] services/identity-catalogue/cmd/server/main.go
- [x] services/identity-catalogue/internal/router/router.go
- [x] services/identity-catalogue/internal/repository/profile_repo.go
- [x] services/identity-catalogue/internal/repository/catalogue_repo.go
- [x] services/identity-catalogue/internal/repository/admin_repo.go
- [x] services/identity-catalogue/internal/service/profile_service.go
- [x] services/identity-catalogue/internal/service/catalogue_service.go
- [x] services/identity-catalogue/internal/service/admin_service.go
- [x] services/identity-catalogue/internal/handler/auth_hook.go
- [x] services/identity-catalogue/internal/handler/profile.go
- [x] services/identity-catalogue/internal/handler/catalogue.go
- [x] services/identity-catalogue/internal/handler/admin.go

## 3. Resource Service (`services/resource`)
- [x] services/resource/cmd/server/main.go
- [x] services/resource/internal/router/router.go
- [x] services/resource/internal/repository/resource_repo.go
- [x] services/resource/internal/repository/interaction_repo.go
- [x] services/resource/internal/service/upload_service.go
- [x] services/resource/internal/service/resource_service.go
- [x] services/resource/internal/handler/upload.go
- [x] services/resource/internal/handler/resource.go
- [x] services/resource/internal/handler/interaction.go

## 4. Moderation & Search Service (`services/moderation-search`)
- [x] services/moderation-search/cmd/server/main.go
- [x] services/moderation-search/internal/router/router.go
- [x] services/moderation-search/internal/repository/moderation_repo.go
- [x] services/moderation-search/internal/repository/search_repo.go
- [x] services/moderation-search/internal/repository/notification_repo.go
- [x] services/moderation-search/internal/service/moderation_service.go
- [x] services/moderation-search/internal/service/search_service.go
- [x] services/moderation-search/internal/service/notification_service.go
- [x] services/moderation-search/internal/handler/moderation.go
- [x] services/moderation-search/internal/handler/search.go
- [x] services/moderation-search/internal/handler/notification.go

## 5. File-Check Worker (`services/worker-file-check`)
- [x] services/worker-file-check/cmd/worker/main.go
- [x] services/worker-file-check/internal/consumer/job_runner.go
- [x] services/worker-file-check/internal/scanner/clamav.go
- [x] services/worker-file-check/internal/scanner/signature.go
- [x] services/worker-file-check/internal/extractor/text.go
- [x] services/worker-file-check/internal/repository/check_repo.go

## 6. Notification Worker (`services/worker-notification`)
- [x] services/worker-notification/cmd/worker/main.go
- [x] services/worker-notification/internal/consumer/event_handler.go
- [x] services/worker-notification/internal/mailer/smtp.go
- [x] services/worker-notification/internal/scheduler/digest.go
- [x] services/worker-notification/internal/repository/delivery_repo.go

## 7. Infrastructure (`infra`)
- [x] infra/docker-compose.yml
- [x] infra/kong/kong.yml
- [x] infra/nats/jetstream.conf
- [x] infra/docker/service.Dockerfile
- [x] infra/docker/frontend.Dockerfile
- [x] infra/k8s/keda-and-hpa.yml

## 8. Frontend (`frontend`)
- [x] frontend/package.json
- [x] frontend/next.config.ts
- [x] frontend/src/lib/supabase/client.ts
- [x] frontend/src/lib/api/client.ts
- [x] frontend/src/lib/api/types.ts
- [x] frontend/src/middleware.ts
- [x] frontend/src/components/layout/AppShell.tsx
- [x] frontend/src/components/search/SearchBar.tsx
- [x] frontend/src/components/resource/ResourceCard.tsx
- [x] frontend/src/components/resource/PreviewViewer.tsx
- [x] frontend/src/components/upload/UploadForm.tsx
- [x] frontend/src/app/page.tsx
- [x] frontend/src/app/(auth)/login/page.tsx
- [x] frontend/src/app/(auth)/register/page.tsx
- [x] frontend/src/app/onboarding/page.tsx
- [x] frontend/src/app/dashboard/page.tsx
- [x] frontend/src/app/search/page.tsx
- [x] frontend/src/app/resources/[id]/page.tsx
- [x] frontend/src/app/contribute/page.tsx
- [x] frontend/src/app/profile/page.tsx
- [x] frontend/src/app/users/[id]/page.tsx
- [x] frontend/src/app/notifications/page.tsx
- [x] frontend/src/app/moderator/page.tsx
- [x] frontend/src/app/admin/page.tsx
