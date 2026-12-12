# NustVerse
A student-built platform for the NUST community. The first release focuses on sharing and finding academic resources organised by course, term, and instructor.

## Development status

The backend has 20 forward SQL migrations through `20261206000400`. Local Compose acceptance covers Auth, the domain school lock, live runtime settings, signed uploads, file and content checks, reviewer decisions and notifications. The AKS manifests and deployment runbook are ready for a first rollout. Production DNS/TLS, hosted Auth and mail, representative load, and backup/restore remain release checks. See the [database progress](DATABASE_PROGRESS.md).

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

## Web client

Use Node 22.19+ (Node 24 recommended), npm 10+ and the running local Docker
stack. Set `NEXT_PUBLIC_API_BASE_URL` before starting the client or building
it. Use `127.0.0.1` for both origins. The local stack defaults allow
`http://127.0.0.1:3001` in CORS and send email links to `/verify` there.

```sh
cd web
npm ci
export NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000/api/v1
npm run dev -- -H 127.0.0.1
```

Open <http://127.0.0.1:3001>. For a production run, stop the development
server, then run `npm run build` and `npx next start -H 127.0.0.1 -p 3001`
with the same API URL.

Build and serve the production Docker image from the repository root.

```sh
docker build --build-arg NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000/api/v1 -t nustverse-web ./web
docker run --rm -p 127.0.0.1:3001:3001 nustverse-web
```

On Linux, add `--network=host` to `docker build` if the default build
network cannot reach the npm registry.

After local migrations finish, load the [demo catalogue](database/seed/catalogue.sql)
from the repository root. The seed can be rerun and adds catalogue options
and allowed domains. Register a local student through the web client and
use Mailpit at <http://127.0.0.1:8025> to confirm the email.

```sh
docker compose -p nustverse-app --env-file infra/.env.local -f infra/docker-compose.yml \
  exec -T postgres psql -U postgres -d postgres -v ON_ERROR_STOP=1 < database/seed/catalogue.sql
```

## Frontend developer handoff

- Browse the API in [local Swagger](http://127.0.0.1:8000/api/docs) or use the [OpenAPI YAML](docs/api/openapi.yaml). The contract covers 118 canonical operations. Two server-only operations return 404 at Kong.
- Use the [API guide](docs/api/API_GUIDE.md) and import the [Postman collection](docs/api/NustVerse.postman_collection.json) for registration, profile onboarding, signed uploads, runtime settings and moderator review. Mailpit captures local confirmation messages at `http://127.0.0.1:8025`. The web client supplies the confirmation page and calls `POST /api/v1/auth/verify`.
- Students see processing, review and publication states. Reviewers see content flags and scores in their queue. Administrators manage registration domains and typed settings, including content thresholds. A held submission needs approval or rejection. A published title or description edit returns through content screening and review.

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

Create new database changes as timestamped SQL migrations. Keep applied migrations unchanged. Supabase Auth owns passwords. The frontend/ directory contains the complete API-only Next.js backend and retained blueprints. The services/ directory contains the NATS workers and [shared Go library](services/pkg/README.md). See the [worker runbook](services/README.md). The [API runbook](frontend/README.md) documents server setup and local checks.

## Backend architecture

Kong verifies protected requests and applies IP limits. Next.js serves all application HTTP routes from `frontend/src/app/api/v1`, checks database roles, and signs MinIO transfers. Supabase supplies Auth and PostgreSQL, with Redis for shared rate limits and cached settings. The Go file-check worker, Python content-check worker and Go notification worker consume durable work over NATS JetStream. Students can download published files through expiring clean-object URLs. Scoped reviewers can preview checked files before publication. The backend ships without an application UI.

The [AKS deployment runbook](docs/deploy/AZURE_AKS.md) covers separate API and signed-files HTTPS hosts, persistent in-cluster MinIO, private services and nightly Blob snapshots. For local containers and offline checks, use the [infra runbook](infra/README.md). See the [endpoint inventory](blueprint/ENDPOINTS.md) and [implementation checklist](blueprint/CHECKLIST.md) for scope and evidence.
