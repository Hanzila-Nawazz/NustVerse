# NustVerse
A student-built platform for the NUST community. The first release focuses on sharing and finding academic resources organised by course, term, and instructor.

## Development status

The database schema is applied locally and privately hosted in the team's Supabase organization. The database baseline contains 12 immutable migrations; three forward runtime-access migrations wire the local backend; a fourth adds the institutional school lock and audited transfer approvals. The local deployment tests also replay later runtime, content-check and signup-hook migrations. The project owner confirmed 42 public tables, migration history, and the access checks for resources and profiles on hosted Supabase. The local backend and Auth integration now pass acceptance; hosted student signup and deployment remain separate release steps. See [database progress](DATABASE_PROGRESS.md) for the handoff.

## Start here

Use Docker with Compose v2, Python 3, Node 22.19+ (Node 24 recommended), npm 10+ and Go 1.24+ for source checks. The backend runs locally without connecting to hosted Supabase. From the repository root:

```sh
python3 infra/init-local.py  # first run only; creates ignored local credentials
python3 infra/preflight.py
DOCKER_BUILDKIT=0 docker compose --env-file infra/.env.local -f infra/docker-compose.yml build next-api
docker image prune -f
DOCKER_BUILDKIT=0 docker compose --env-file infra/.env.local -f infra/docker-compose.yml build file-check-worker
docker image prune -f
docker compose --env-file infra/.env.local -f infra/docker-compose.yml build content-check-worker
docker image prune -f
DOCKER_BUILDKIT=0 docker compose --env-file infra/.env.local -f infra/docker-compose.yml build notification-worker
docker image prune -f
DOCKER_BUILDKIT=0 docker compose --env-file infra/.env.local -f infra/docker-compose.yml build minio-init
docker image prune -f
python3 infra/preflight.py --runtime
COMPOSE_PARALLEL_LIMIT=1 docker compose --env-file infra/.env.local -f infra/docker-compose.yml up -d --no-build
docker compose --env-file infra/.env.local -f infra/docker-compose.yml ps -a
curl --fail http://127.0.0.1:8000/api/v1/healthz
```

Build one image at a time and keep at least 2.5 GiB free for runtime storage writes. For an existing `infra/.env.local`, run `python3 infra/init-local.py --add-content-check` to add the new worker entries. The first startup pulls missing images, initializes local Auth, replays immutable migrations, and creates private storage credentials/policies. See the [infra runbook](infra/README.md) for exact services, setup failures and disk requirements. To stop while preserving data, run `docker compose --env-file infra/.env.local -f infra/docker-compose.yml stop`. Never prune volumes.

Open [Swagger UI](http://127.0.0.1:8000/api/docs), read the [API guide](docs/api/API_GUIDE.md), or import the [Postman collection](docs/api/NustVerse.postman_collection.json). The [OpenAPI YAML](docs/api/openapi.yaml) describes all 114 canonical operations. Mailpit captures local verification messages at `http://127.0.0.1:8025`. There is no application UI or client confirmation page yet. The separate [CLI database setup](docs/database/local-development.md) is for database work, not this Compose backend.

For a fresh development stack, `python3 infra/tests/smoke.py` creates synthetic catalogue/accounts, bootstraps an audited test reviewer and exercises Auth plus a real upload lifecycle. It retains synthetic data and takes over ten minutes at the normal upload expiry. It is a development acceptance command, not a production seed. Without it, provision approved local catalogue/domain records before signing up. Source-only API checks need no running services:

```sh
cd frontend
npm ci
npm run docs:validate
npm run lint
npm run typecheck
npm run test:coverage
npm run build
npm run test:smoke
```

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
- [Azure AKS deployment](docs/deploy/AZURE_AKS.md)

## Collaboration

Work on a feature branch and open a pull request for a teammate to review before merging into `main`. Keep each change focused and describe its purpose and verification. Never commit secrets or real student data.

Create new database changes as timestamped SQL migrations. Keep applied migrations unchanged. Supabase Auth owns passwords. The frontend/ directory contains the complete API-only Next.js backend and retained blueprints. The services/ directory contains the NATS workers and [shared Go library](services/pkg/README.md). See the [worker runbook](services/README.md). The [API runbook](frontend/README.md) documents the implemented backend and local verification and its local checks.

## Approved API architecture
Backend only: Kong -> Next.js route handlers in frontend/src/app/api/v1 -> Supabase PostgreSQL/Auth,
with Redis, private MinIO and NATS-fed Go file-check and notification workers plus a Python content-check worker. No UI. Older NestJS/Go HTTP
blueprints are superseded by the owner decision of 28 November 2026.
See [endpoint inventory](blueprint/ENDPOINTS.md), [implementation checklist](blueprint/CHECKLIST.md)
and [architecture reconciliation](blueprint/CONSISTENCY.md). Markdown sibling files define future code;
checked blueprint targets are design coverage, not passing runtime implementation.

Local backend containers and offline infrastructure checks: [infra runbook](infra/README.md).
