# Local database development

NustVerse uses PostgreSQL through Supabase. These instructions set up a local copy with Docker. Use the [hosted deployment guide](hosted-deployment.md) for the team project.

## Prerequisites

- Node.js 22 or newer and npm. Initial setup was performed with Node.js 24.
- Docker Desktop running with Linux containers.
- Internet access for the first dependency and container-image downloads.

The Supabase CLI version is pinned in `package.json`; `package-lock.json` records its dependencies. No global Supabase installation or Supabase account login is needed for this local setup.

## First setup on another computer

On Windows, first open PowerShell as Administrator in the repository root and run the scoped firewall setup (the execution-policy override applies only to this command):

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\protect-local-database.ps1
```

Then open an ordinary PowerShell in the repository root, start Docker Desktop, and run:

```powershell
npm.cmd ci
docker network create --driver bridge --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 nustverse-local
npm.cmd run db:start
```

Create the network only once. If it already exists, inspect it with `docker network inspect nustverse-local`. The intended host-binding option is `127.0.0.1`, but the network setting alone is not proof that published ports use it: check actual bindings with `docker ps`.

Windows workaround verified on 25 November 2026: Docker still publishes ports on all interfaces despite the custom network default. The enabled Windows firewall rule `NustVerse-Local-Supabase-Block-Remote` blocks non-loopback IPv4/IPv6 inbound TCP traffic on 54321-54324 for every profile. Its active filters were verified and Studio remains accessible through 127.0.0.1. Keep Windows Firewall enabled; reconfigure the rule if ports change. A second-device network test has not been performed. This is a Windows-specific workaround; other operating systems need their own verified localhost binding or firewall setup.

After starting the services, run `npx.cmd --no-install supabase migration up` to apply any pending local migrations. Open [Studio's table editor](http://127.0.0.1:54323/project/default/editor) and choose the `public` schema to inspect the tables. Make schema changes through migrations.

Use `npm.cmd` in Windows PowerShell if Windows blocks the `npm.ps1` script. There is no need to change the machine's execution policy.

## Daily use

```powershell
npm.cmd run db:start
npm.cmd run db:status
npm.cmd run db:stop
```

To apply future reviewed migrations locally (CLI 3.4 defaults to the local target), run `npx.cmd --no-install supabase migration up`. Do not add a remote target unless deploying with separate approval.

`db:stop` stops this project's services and preserves local data. Start Docker Desktop before starting the database again. Avoid reset commands or `stop --no-backup` unless deliberately rebuilding disposable data; they can remove local records.

Default local addresses:

| Service | Address |
| --- | --- |
| Supabase Studio (database dashboard) | http://127.0.0.1:54323 |
| Local test email inbox | http://127.0.0.1:54324 |
| Supabase API | http://127.0.0.1:54321 |
| PostgreSQL | 127.0.0.1:54322 |

The CLI's start/status output includes local credentials. View it locally when connecting a database client; do not paste it into issues, commits, or shared screenshots. Put application credentials in ignored `.env` files when integration begins.

## What is configured

- `supabase/config.jsonc` contains the local project settings (CLI v3 uses JSON with comments).
- PostgreSQL major version 17 is the generated CLI default. Verify compatibility with the hosted database before deployment.
- PostgreSQL, Auth, API, Studio, and the email-testing service support database development.
- Supabase Storage, Realtime, Edge Functions, and Analytics are disabled for this phase. This does not replace the submitted Azure Blob/MinIO storage plan.
- Seeding is disabled until approved synthetic seed data exists.
- Auth uses development defaults. The application migrations define roles, enable RLS, and close default app grants. Signup enforcement, production email policies, and backend access are integration tasks.

Use the hosted team project for approved remote verification.

## Database changes and GitHub

Run `npm.cmd run db:test` to initialize the managed Auth schema, replay all migrations in a disposable PostgreSQL instance, and check catalogue rules, app workflow, legacy support upgrade and concurrent operations. The runner uses cached PostgreSQL and Auth images from local Supabase startup and publishes no ports. The PostgreSQL instance and Auth initializer share an isolated network namespace. The main local stack can stay stopped. Run `npm.cmd run db:test:catalogue` for the original catalogue-only check. See the [hosted deployment guide](hosted-deployment.md) for the teammate handoff.

Create migrations only after the relevant design is approved:

```powershell
npm.cmd run db:migration:new -- create_academic_structure
```

The CLI creates a timestamped SQL file under `supabase/migrations/`. Review its SQL before applying it. Applied migrations must not be silently rewritten; add a new migration for subsequent changes. Use Studio to inspect data, and keep structural changes reproducible in migrations.

Each task follows: feature branch, focused changes, local verification, commit, push, pull request, teammate review, then merge. Never push directly to `main`. Commit/push actions require Hanzila's approval during assisted sessions.

Commit the configuration, package manifest and lockfile, migrations, synthetic seeds, and documentation. Do not commit `node_modules`, local logs, Supabase temporary files, credentials, or database exports. GitHub holds database construction instructions; Docker holds the running local database and its data.

Official reference: [Supabase local development](https://supabase.com/docs/guides/local-development).


## API and worker Compose stack

The backend integration phase also provides an independent slim local stack in [infra/README.md](../../infra/README.md).
It runs PostgreSQL17.12, official Supabase Auth and local Mailpit alongside Kong/Next/workers/Redis/NATS/MinIO/ClamAV.
Use that runbook for application integration. Its named database volume is separate from this CLI-managed stack;
never point it at a hosted DSN or reuse CLI volumes. It replays the same immutable migration files and records
compatible Supabase migration history with exact-source checks. Do not run both stacks as a prerequisite.
The Compose stack uses restricted runtime roles. Migration `20261206000400` gives the API and notification
worker a private identity lookup that works with Auth schema usage revoked. Runtime connections use their
own credentials. Run `python3 infra/tests/migration_smoke.py` for disposable GoTrue migration and permission checks.
