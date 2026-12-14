# NustVerse

Past papers, notes, slides and lab manuals from every NUST school, in one searchable archive.

**Live site:** [nustverse.tech](https://nustverse.tech) · **User guide:** [nustverse.tech/docs](https://nustverse.tech/docs) · **API:** [api.nustverse.tech/api/docs](https://api.nustverse.tech/api/docs)

![The NustVerse home page](docs/images/home.webp)

## Why we built it

Course material at NUST lives in WhatsApp groups and private drives. You cannot search it by course, term or instructor, and most of it disappears when a batch graduates.

NustVerse keeps it in one place. A student uploads a file, the system scans it, a moderator approves it, and everyone with a NUST email can find and download it. The catalogue covers 3,507 courses in 27 schools on 8 campuses.

## What you can do with it

- **Find a file.** Search by course code, title or instructor, and filter by campus, school, term and type. Small spelling mistakes still work.
- **Share a file.** Pick the course, add the file and follow each step of the review.
- **Follow courses.** New files appear on your dashboard and in your notifications.
- **Review uploads.** Moderators see the file, the scan results and the content check before they decide.
- **Run the site.** Administrators manage the catalogue, roles, settings and reports. Their actions go to an audit log.
- **Learn while you use it.** Focus mode explains any part of a page when you point at it.

| Dashboard | Search |
| --- | --- |
| ![Dashboard with new files and uploads](docs/images/dashboard.webp) | ![Search results for a course code](docs/images/browse.webp) |
| **A file and its checks** | **Moderator review** |
| ![Details of a file with scan result](docs/images/file.webp) | ![A moderator decides on an upload](docs/images/review.webp) |

The screenshots use sample data.

## How it works

![The browser, the cluster on Azure and the services outside it](docs/images/architecture.webp)

A request goes through the Kong gateway, which checks the token and the rate limit. The API then checks the session and the role in the database. Slow work does not block the user: the API saves an event with the upload, NATS JetStream keeps it on disk, and a worker picks it up.

**What happens to an upload**

![From quarantine to a published file](docs/images/upload-pipeline.webp)

1. The browser sends the file straight to a private quarantine bucket with a link that works for 10 minutes.
2. A Go worker checks the real file type, scans it with ClamAV and compares its SHA-256 hash with earlier uploads.
3. A Python worker looks for abusive text and unsafe pictures. A flagged file waits for a person.
4. A moderator approves it, asks for changes or rejects it.
5. A published file is downloaded through a link that works for 5 minutes.

## Built with

| Part | Technology |
| --- | --- |
| Website | Next.js 15, React 19, TypeScript, CSS Modules |
| API | Next.js route handlers, TypeScript, Zod. 137 operations, described in OpenAPI |
| Gateway | Kong |
| Workers | Go (file checks, notifications) and Python (content checks) |
| Database and sign-in | PostgreSQL and Auth on Supabase, 36 SQL migrations |
| Messages | NATS JetStream |
| Files | MinIO, with ClamAV for virus scans |
| Cache and rate limits | Redis |
| Hosting | Azure Kubernetes Service, Azure Container Registry, nightly backups to Azure Blob |
| Delivery | GitHub Actions runs the tests, builds the images and updates the cluster without downtime |

## Run it yourself

You need Docker with Compose v2, Python 3 and Node 22.19 or newer (up to 24). Nothing connects to the live site.

```sh
git clone https://github.com/Hanzila-Nawazz/NustVerse
cd NustVerse
python3 infra/init-local.py      # creates local passwords
python3 infra/preflight.py
docker compose --env-file infra/.env.local -f infra/docker-compose.yml build
docker compose --env-file infra/.env.local -f infra/docker-compose.yml up -d
curl http://127.0.0.1:8000/api/v1/healthz

cd web
npm ci
export NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000/api/v1
npm run dev -- -H 127.0.0.1      # open http://127.0.0.1:3001
```

The [development guide](docs/development.md) covers sample data, small disks, tests and how to add a migration.

## Where things are

| Folder | Content |
| --- | --- |
| `web/` | The website and the user guide |
| `frontend/` | The HTTP API. The name is from an early plan |
| `services/` | The Go and Python workers |
| `supabase/` | Database migrations and tests |
| `infra/` | Docker Compose, gateway and Kubernetes files |
| `docs/` | API guide, database, deployment and requirements |

More to read: [API guide](docs/api/API_GUIDE.md), [database schema](docs/database/application-schema.md), [deployment on Azure](docs/deploy/AZURE_AKS.md), [backup and restore](docs/deploy/RESTORE.md), [requirements](docs/requirements/SRS.md).

## Team

Built by software engineering students at NUST for Web Engineering and Cloud Computing.

- [Hanzila Nawaz](https://github.com/Hanzila-Nawazz), team lead
- [Ali Akbar](https://github.com/fromearth03)
- [Danyal Khalid](https://github.com/d-khalid)
- Muhammad Safiullah, Cloud Computing

NustVerse is a student project. It is not an official NUST service.
