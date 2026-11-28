# NustVerse Blueprint Checklist

Checked means the canonical Markdown contract exists, not that code is implemented.
Every listed target has a sibling <target>.md. Keep reference-only Markdown notes;
do not generate their retired code targets. See [consistency decisions](CONSISTENCY.md).

Sources of truth: AGENTS.md, PROJECT_CONTEXT.md, README.md, DATABASE_PROGRESS.md,
docs/requirements/SRS.md, docs/database/*.md and supabase/migrations/*.sql.

## Workspace
- [x] services/go.work

## Shared Go library
- [x] services/pkg/auth/jwt.go
- [x] services/pkg/config/config.go
- [x] services/pkg/db/postgres.go
- [x] services/pkg/errors/errors.go
- [x] services/pkg/events/nats.go
- [x] services/pkg/events/outbox.go
- [x] services/pkg/go.mod
- [x] services/pkg/httputil/response.go
- [x] services/pkg/middleware/auth.go
- [x] services/pkg/middleware/logging.go
- [x] services/pkg/middleware/ratelimit.go
- [x] services/pkg/nats/client.go
- [x] services/pkg/storage/azureblob.go
- [x] services/pkg/storage/minio.go
- [x] services/pkg/storage/storage.go
- [x] services/pkg/telemetry/health.go

## Identity and catalogue
- [x] services/identity-catalogue/Dockerfile
- [x] services/identity-catalogue/cmd/server/main.go
- [x] services/identity-catalogue/go.mod
- [x] services/identity-catalogue/internal/handler/admin.go
- [x] services/identity-catalogue/internal/handler/auth_hook.go
- [x] services/identity-catalogue/internal/handler/catalogue.go
- [x] services/identity-catalogue/internal/handler/profile.go
- [x] services/identity-catalogue/internal/handler/support.go
- [x] services/identity-catalogue/internal/model/catalogue.go
- [x] services/identity-catalogue/internal/model/profile.go
- [x] services/identity-catalogue/internal/repository/admin_repo.go
- [x] services/identity-catalogue/internal/repository/catalogue_repo.go
- [x] services/identity-catalogue/internal/repository/profile_repo.go
- [x] services/identity-catalogue/internal/repository/support.go
- [x] services/identity-catalogue/internal/router/router.go
- [x] services/identity-catalogue/internal/service/admin_service.go
- [x] services/identity-catalogue/internal/service/catalogue.go
- [x] services/identity-catalogue/internal/service/catalogue_service.go
- [x] services/identity-catalogue/internal/service/profile_service.go
- [x] services/identity-catalogue/internal/service/support.go

## Resources
- [x] services/resource/Dockerfile
- [x] services/resource/cmd/server/main.go
- [x] services/resource/go.mod
- [x] services/resource/internal/handler/download.go
- [x] services/resource/internal/handler/draft.go
- [x] services/resource/internal/handler/health.go
- [x] services/resource/internal/handler/interaction.go
- [x] services/resource/internal/handler/resource.go
- [x] services/resource/internal/handler/upload.go
- [x] services/resource/internal/model/resource.go
- [x] services/resource/internal/repository/file.go
- [x] services/resource/internal/repository/interaction_repo.go
- [x] services/resource/internal/repository/resource_repo.go
- [x] services/resource/internal/router/router.go
- [x] services/resource/internal/service/event.go
- [x] services/resource/internal/service/resource.go
- [x] services/resource/internal/service/resource_service.go
- [x] services/resource/internal/service/storage.go
- [x] services/resource/internal/service/upload_service.go

## Moderation and search
- [x] services/moderation-search/Dockerfile
- [x] services/moderation-search/cmd/server/main.go
- [x] services/moderation-search/go.mod
- [x] services/moderation-search/internal/handler/audit.go
- [x] services/moderation-search/internal/handler/health.go
- [x] services/moderation-search/internal/handler/moderation.go
- [x] services/moderation-search/internal/handler/notification.go
- [x] services/moderation-search/internal/handler/search.go
- [x] services/moderation-search/internal/model/moderation.go
- [x] services/moderation-search/internal/model/search.go
- [x] services/moderation-search/internal/repository/audit.go
- [x] services/moderation-search/internal/repository/moderation_repo.go
- [x] services/moderation-search/internal/repository/notification_repo.go
- [x] services/moderation-search/internal/repository/search_repo.go
- [x] services/moderation-search/internal/router/router.go
- [x] services/moderation-search/internal/service/moderation_service.go
- [x] services/moderation-search/internal/service/notification_service.go
- [x] services/moderation-search/internal/service/search_service.go

## File-check worker
- [x] services/file-check-worker/Dockerfile
- [x] services/file-check-worker/cmd/worker/main.go
- [x] services/file-check-worker/go.mod
- [x] services/file-check-worker/internal/consumer/job_runner.go
- [x] services/file-check-worker/internal/extractor/text.go
- [x] services/file-check-worker/internal/repository/check_repo.go
- [x] services/file-check-worker/internal/scanner/clamav.go
- [x] services/file-check-worker/internal/scanner/signature.go

## Notification worker
- [x] services/notification-worker/Dockerfile
- [x] services/notification-worker/cmd/worker/main.go
- [x] services/notification-worker/go.mod
- [x] services/notification-worker/internal/consumer/event_handler.go
- [x] services/notification-worker/internal/mailer/smtp.go
- [x] services/notification-worker/internal/repository/delivery_repo.go
- [x] services/notification-worker/internal/repository/outbox.go
- [x] services/notification-worker/internal/scheduler/digest.go

## Infrastructure
- [x] infra/.env.example
- [x] infra/docker/frontend.Dockerfile
- [x] infra/docker/service.Dockerfile
- [x] infra/docker-compose.yml
- [x] infra/k8s/keda-and-hpa.yml
- [x] infra/kong/kong.yml
- [x] infra/kong/plugins/jwt.yml
- [x] infra/kong/plugins/rate-limiting.yml
- [x] infra/kong/render.py
- [x] infra/minio/init.sh
- [x] infra/nats/nats.conf
- [x] infra/redis/redis.conf

## Frontend
- [x] frontend/Dockerfile
- [x] frontend/next.config.ts
- [x] frontend/package.json
- [x] frontend/src/app/(app)/courses/[courseId]/page.tsx
- [x] frontend/src/app/(app)/courses/page.tsx
- [x] frontend/src/app/(app)/moderator/queue/page.tsx
- [x] frontend/src/app/(auth)/login/page.tsx
- [x] frontend/src/app/(auth)/register/page.tsx
- [x] frontend/src/app/(auth)/verify/page.tsx
- [x] frontend/src/app/admin/page.tsx
- [x] frontend/src/app/api/healthz/route.ts
- [x] frontend/src/app/auth/callback/route.ts
- [x] frontend/src/app/contribute/page.tsx
- [x] frontend/src/app/dashboard/page.tsx
- [x] frontend/src/app/layout.tsx
- [x] frontend/src/app/moderator/page.tsx
- [x] frontend/src/app/notifications/page.tsx
- [x] frontend/src/app/onboarding/page.tsx
- [x] frontend/src/app/page.tsx
- [x] frontend/src/app/profile/page.tsx
- [x] frontend/src/app/resources/[id]/page.tsx
- [x] frontend/src/app/search/page.tsx
- [x] frontend/src/app/users/[id]/page.tsx
- [x] frontend/src/components/layout/AppShell.tsx
- [x] frontend/src/components/layout/Sidebar.tsx
- [x] frontend/src/components/moderation/ModerationQueue.tsx
- [x] frontend/src/components/moderation/ReviewPanel.tsx
- [x] frontend/src/components/resource/PreviewViewer.tsx
- [x] frontend/src/components/resource/ResourceCard.tsx
- [x] frontend/src/components/search/SearchBar.tsx
- [x] frontend/src/components/search/SearchFilters.tsx
- [x] frontend/src/components/upload/UploadForm.tsx
- [x] frontend/src/hooks/useAuth.ts
- [x] frontend/src/hooks/useResource.ts
- [x] frontend/src/hooks/useSearch.ts
- [x] frontend/src/lib/api/client.ts
- [x] frontend/src/lib/api/identity.ts
- [x] frontend/src/lib/api/moderation.ts
- [x] frontend/src/lib/api/resource.ts
- [x] frontend/src/lib/api/search.ts
- [x] frontend/src/lib/api/types.ts
- [x] frontend/src/lib/supabase/client.ts
- [x] frontend/src/lib/supabase/server.ts
- [x] frontend/src/lib/types/api.ts
- [x] frontend/src/middleware.ts
- [x] frontend/tailwind.config.ts

## Consolidated reference notes
These retain old Markdown locations without adding alternate code targets.
- frontend/middleware.ts.md
- frontend/src/app/(app)/admin/page.tsx.md
- frontend/src/app/(app)/dashboard/page.tsx.md
- frontend/src/app/(app)/layout.tsx.md
- frontend/src/app/(app)/moderator/page.tsx.md
- frontend/src/app/(app)/profile/page.tsx.md
- frontend/src/app/(app)/resources/[resourceId]/page.tsx.md
- frontend/src/app/(app)/search/page.tsx.md
- frontend/src/app/(app)/upload/page.tsx.md
- frontend/src/components/layout/Navbar.tsx.md
- frontend/src/components/resource/UploadForm.tsx.md
- infra/nats/jetstream.conf.md
- services/file-check-worker/cmd/main.go.md
- services/file-check-worker/internal/config/config.go.md
- services/file-check-worker/internal/repository/job.go.md
- services/file-check-worker/internal/worker/checker.go.md
- services/file-check-worker/internal/worker/clamav.go.md
- services/file-check-worker/internal/worker/consumer.go.md
- services/file-check-worker/internal/worker/extractor.go.md
- services/identity-catalogue/cmd/main.go.md
- services/identity-catalogue/internal/config/config.go.md
- services/identity-catalogue/internal/handler/health.go.md
- services/identity-catalogue/internal/repository/catalogue.go.md
- services/identity-catalogue/internal/repository/domain.go.md
- services/identity-catalogue/internal/repository/profile.go.md
- services/identity-catalogue/internal/service/profile.go.md
- services/moderation-search/cmd/main.go.md
- services/moderation-search/internal/repository/moderation.go.md
- services/moderation-search/internal/repository/search.go.md
- services/moderation-search/internal/service/moderation.go.md
- services/moderation-search/internal/service/search.go.md
- services/notification-worker/cmd/main.go.md
- services/notification-worker/internal/config/config.go.md
- services/notification-worker/internal/repository/notification.go.md
- services/notification-worker/internal/worker/consumer.go.md
- services/notification-worker/internal/worker/inbox.go.md
- services/notification-worker/internal/worker/mailer.go.md
- services/pkg/db/pool.go.md
- services/pkg/minio/client.go.md
- services/pkg/response/response.go.md
- services/resource/cmd/main.go.md
- services/resource/internal/repository/interaction.go.md
- services/resource/internal/repository/resource.go.md
