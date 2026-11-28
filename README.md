# NustVerse
A student-built platform for the NUST community. The first release focuses on sharing and finding academic resources organised by course, term, and instructor.

## Development status

The database schema is applied locally and privately hosted in the team's Supabase organization. The database baseline contains12 immutable migrations; three forward runtime-access migrations now wire the local backend. The local tests replay all15. The project owner confirmed 42 public tables, migration history, and the access checks for resources and profiles on hosted Supabase. The local backend and Auth integration now pass acceptance; hosted student signup and deployment remain separate release steps. See [database progress](DATABASE_PROGRESS.md) for the handoff.

## Start here

Follow the [local setup guide](docs/database/local-development.md) for prerequisites and Windows network setup. Then run `npm.cmd run db:test` for the disposable database test suite. Open the [local table editor](http://127.0.0.1:54323/project/default/editor) while the local Supabase stack is running.

| Path | What belongs there |
| --- | --- |
| `supabase/migrations/` | Ordered SQL changes that build the application schema |
| `supabase/tests/` | Database checks and synthetic fixtures |
| `supabase/config.jsonc` | Local Supabase settings |
| `scripts/` | Setup and test commands |
| `docs/database/` | Schema, local setup, and hosted deployment guides |
| `docs/requirements/` | Submitted requirements index |

## Project documentation

- [Submitted requirements and cloud proposal](docs/requirements/SRS.md)
- [Project context and approved decisions](PROJECT_CONTEXT.md)
- [Database progress and next action](DATABASE_PROGRESS.md)
- [Local database development](docs/database/local-development.md)
- [Academic catalogue design and testing](docs/database/academic-catalogue.md)
- [Application schema and integration boundaries](docs/database/application-schema.md)
- [Hosted Supabase deployment and GitHub handoff](docs/database/hosted-deployment.md)

## Collaboration

Work on a feature branch and open a pull request for a teammate to review before merging into `main`. Keep each change focused and describe its purpose and verification. Never commit secrets or real student data.

Create new database changes as timestamped SQL migrations. Keep applied migrations unchanged. Supabase Auth owns passwords. The frontend/ directory contains the complete API-only Next.js backend and retained blueprints; services/ contains the implemented NATS Go workers and [shared Go library](services/pkg/README.md). See the [worker runbook](services/README.md). The [API runbook](frontend/README.md) documents the implemented backend and local verification and its local checks.

## Approved API architecture
Backend only: Kong -> Next.js route handlers in frontend/src/app/api/v1 -> Supabase PostgreSQL/Auth,
with Redis, private MinIO and NATS-fed Go file-check/notification workers. No UI. Older NestJS/Go HTTP
blueprints are superseded by the owner decision of 28 November 2026.
See [endpoint inventory](blueprint/ENDPOINTS.md), [implementation checklist](blueprint/CHECKLIST.md)
and [architecture reconciliation](blueprint/CONSISTENCY.md). Markdown sibling files define future code;
checked blueprint targets are design coverage, not passing runtime implementation.

Local backend containers and offline infrastructure checks: [infra runbook](infra/README.md).
