# Deploy the NustVerse database and hand it off

Use this runbook from the NustVerse repo root in PowerShell. The commands target Supabase CLI 3.4.0, pinned in the repository. The first hosted milestone is a private database that the team can inspect. Student sign-up and the live application have a separate release gate below.

The project owner has completed the initial private deployment and confirmed the migration count, table count, support table rename, and the permissions samples for resources and profiles. See [database progress](../../DATABASE_PROGRESS.md) for the recorded result. Use sections 1–3 when verifying a new environment or releasing further migrations.

## 1. Prepare the exact database release

1. Agree on the owner, team organization, project name, environment, budget, and region. Choose a region close to the planned backend and compatible with the team's data location requirements. Use a separate project for staging and production when both are needed.
2. Start Docker Desktop. Run the checks from the branch you intend to release. Record the branch and last migration in the team handoff. For the AKS release with Microsoft sign-in, apply migrations through `20261212000100`.

   ```powershell
   git status --short --branch
   npm.cmd ci
   npm.cmd run db:test
   ```

3. Create or select the project in the [Supabase dashboard](https://supabase.com/dashboard). For initial private verification, disable the Data API and automatic API grants and enable automatic RLS where the project creation form offers these options. Verify the organization and project reference, then check the PostgreSQL major version. Local verification uses 17.12. If the hosted major differs, rehearse on that major in staging before a production release.
4. Save the generated database password in the team's approved password manager. Give teammates dashboard access through individual accounts with suitable permissions. In the Auth dashboard, keep self-service signup off for the private schema verification. Keep feature credentials and DNS work in the correct project.

## 2. Preview and apply the migrations

For a new empty project, the preview should list the complete migration series. For an existing project, confirm its migration history and take a backup first. If the preview shows unexpected history, project reference, existing app tables or skipped migrations, stop and investigate the difference.

```powershell
npx.cmd --no-install supabase --version
npx.cmd --no-install supabase login
npx.cmd --no-install supabase link --project-ref YOUR_PROJECT_REF
npx.cmd --no-install supabase migration list --remote
npx.cmd --no-install supabase db push --remote --dry-run
npx.cmd --no-install supabase db push --remote
npx.cmd --no-install supabase migration list --remote
npx.cmd --no-install supabase db push --remote --dry-run
```

Replace `YOUR_PROJECT_REF` with the value from the selected dashboard project. Complete login and enter any password interactively. Approve the real push only after checking the target printed by the CLI. The last preview should show no pending migrations. The commands apply schema and committed migration data, including base roles and platform settings. Local fixture SQL under `supabase/tests/` stays local to the test runner.

If a migration fails, record its version and sanitized error, recheck history, repair the cause and preview again. Applied SQL stays in Git as written. Use a follow-up migration for a schema correction. Plan a restore with the project owner if a failure requires it. [Supabase migration deployment guide](https://supabase.com/docs/guides/deployment/database-migrations)

The historical `GRANT USAGE ON SCHEMA auth` in `20261129000100` can emit `no privileges were granted for "auth"`. The platform owns that schema. Preserve the applied migration history and reuse the four runtime roles. Future role provisioning should check `pg_roles` before creating a role, since PostgreSQL roles are cluster-wide. Migration `20261206000400` changes only application-owned functions. The API and notification worker use `app_private.auth_user(uuid)` even where the older Auth schema grant succeeded. Apply the migration before starting either updated service.

## 3. Verify the hosted schema and access

1. In **Table Editor**, choose the `public` schema and inspect representative tables such as `courses`, `profiles`, `resources`, `support_requests`, `catalogue_requests` and `audit_log`. At migration `20261125001200` there should be **42 app tables**, with `support_requests` present and `batch_change_requests` absent.
2. In **SQL Editor**, run these read-only queries as a dashboard administrator.

   ```sql
   SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version;
   SELECT count(*) FROM pg_tables WHERE schemaname = 'public';
   SELECT to_regclass('public.support_requests'), to_regclass('public.batch_change_requests');
   SELECT extname FROM pg_extension WHERE extname = 'pg_trgm';
   SELECT rolname,
          has_table_privilege(rolname, 'public.resources', 'SELECT') AS can_read_resources,
          has_table_privilege(rolname, 'public.profiles', 'UPDATE') AS can_update_profiles
   FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role');
   SELECT rolname,
          has_schema_privilege(rolname, 'auth', 'USAGE') AS direct_auth_usage,
          has_function_privilege(rolname, 'app_private.auth_user(uuid)', 'EXECUTE') AS can_lookup_identity
   FROM pg_roles WHERE rolname IN (
       'nustverse_api', 'nustverse_notification', 'nustverse_scanner', 'nustverse_content_check'
   );
   ```

   Expect all reviewed migration versions, the renamed support table, `pg_trgm`, and false privilege checks for all three roles. The local migration test reports 44 public tables through `20261206000400`. Compare hosted counts after accounting for any project-specific tables. The dashboard owner can inspect the data while ordinary API roles remain closed.
3. Expect lookup execution only for the API and notification roles. Direct Auth usage can be false for all four roles on hosted Supabase. Smoke-test profile loading and delivery with their runtime connections after releasing the updated services. Record the project reference, region, PostgreSQL major, latest migration version, verified table count and access result in the handoff. Keep screenshots free of connection strings and credentials. At this point the hosted database is online for private inspection.

## 4. Configure the project before opening the app to students

- **Reference data.** Load team-approved campuses, schools, programmes, courses, resource types and institutional email domains. Version shared reference data through a reviewed migration or a documented idempotent import. The local tests use fictional students and must stay out of the hosted database.
- **Auth URLs and email.** Set the production site URL and exact callback URLs for that environment. Configure and verify a custom SMTP sender for real email delivery. Set the agreed email confirmation, password and verification-link expiry policies from AUTH1–5. Enable secure email change and secure password change. Apply migration `20261206000500` before deploying the email flows. Verify signup eligibility, link expiry, recovery, both email-change confirmations and reauthentication in staging. [Supabase SMTP setup](https://supabase.com/docs/guides/auth/auth-smtp)
- **Enforce allowed domains before opening sign-ups.** After applying `20261206000300`, configure the PostgreSQL Before User Created hook `public.nustverse_before_user_created` in Supabase. Keep public signup disabled until the native hook and a denied direct signup have been verified. See the [AKS runbook](../deploy/AZURE_AKS.md) for the full setup. [Supabase Before User Created hook](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook)
- **Backend and worker connections.** Get connection details from **Connect**. Use a direct connection where reachable or the session pooler when IPv4 compatibility is needed. Use TLS. Store credentials in the hosting secret store. Set passwords for the existing restricted Next API and worker roles and verify their access before enabling endpoints. For clients, use the project URL and publishable key only where intended. Database passwords, secret/service-role keys, SMTP credentials and access tokens stay server-side. [Supabase connection options](https://supabase.com/docs/guides/database/connecting-to-postgres)
- **Bootstrap and end-to-end checks.** After the Auth and role path exists, bootstrap the first administrator through an approved, audited process. Test one verified student through profile setup, Contribute, catalogue review, publication, search and download. Check denial for unverified and unrelated users. Enforce the required catalogue choice on submission when a draft requests a missing option. The current SQL stores the request but does not enforce that gate. Verify the scanner, private object storage, signed links, and notification/event consumers separately from SQL.
- **Recovery and operations.** The team Supabase Free project uses the nightly AKS database dump and seven-day active Blob retention. The deployment owner verifies the job before launch and rehearses recovery with the database owner every quarter. MinIO recovery uses its own snapshot. [AKS backup setup](../deploy/AZURE_AKS.md#4-create-blob-storage-and-the-backup-policy), [Restore runbook](../deploy/RESTORE.md)

## 5. Commit, push and open the PR after hosted schema verification

1. Review the working tree on `feat/local-database-setup`. Commit the migrations, tests and synthetic fixtures, local config, npm manifest and lockfile, setup scripts, README, project notes, and database docs. Include the submitted Word documents only if their redistribution to the repository is approved. Keep database dumps, environment files, keys, npm dependencies, Docker data, logs and `supabase/.temp/` out of Git.
2. Stage the files deliberately and inspect both names and contents before committing.

   ```powershell
   git status --short --branch
   git add -- .gitignore README.md AGENTS.md PROJECT_CONTEXT.md DATABASE_PROGRESS.md package.json package-lock.json scripts/ supabase/ docs/database/ docs/requirements/SRS.md
   git diff --cached --name-only
   git diff --cached --check
   git diff --cached
   git commit -m "Add NustVerse database schema and verification"
   git push -u origin feat/local-database-setup
   ```

   The requirements index works independently of the submitted Word documents. If approved for redistribution, stage the originals by exact name and add their links to the index. Inspect the staged diff locally and remove any unwanted file from staging before committing.
3. On GitHub, choose **Compare & pull request**, with base `main` and compare `feat/local-database-setup`. Title it **Add NustVerse database schema and verification**. In the description, list the migration range, the results of `npm.cmd run db:test`, the private hosted verification, and the Auth and backend items still pending. Add a teammate as reviewer. Resolve feedback, rerun checks for any changes, and merge after the team's approval. Use a reviewed migration PR before each future production schema deployment. [GitHub pull request instructions](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/creating-a-pull-request)
