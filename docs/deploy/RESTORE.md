# Restore a NustVerse database backup

The AKS job writes a gzip bundle to the private `postgres-backups/nightly/` prefix. Each bundle represents one PostgreSQL snapshot. It contains `app.dump` (custom-format schema and data for `public` and `app_private`), durable `auth.users` rows, per-table counts, migration versions, and SHA-256 checksums. The archive includes student data and password hashes. Keep it on restricted, encrypted storage and remove temporary copies after verification.

Supabase provisions the Auth schema. The restore keeps user UUIDs, account state and password hashes, and reconstructs the supported email identities. Existing sessions, MFA enrollments, pending email changes, confirmation links, and recovery tokens must be reissued or enrolled again. Restore SQL also excludes managed extensions and other managed schemas. The database bundle contains file metadata. Recover the file bytes from the separate MinIO snapshot.

## 1. Select a backup

Use Storage Blob Data Reader access to list the bundles. Record the blob name and creation time in the incident or drill record. Use the newest successful bundle that precedes the incident and pair it with a completed MinIO snapshot as close to that time as possible.

```bash
umask 077
restore_dir=$(mktemp -d)
az storage blob list --account-name "$BLOB_ACCOUNT" --container-name postgres-backups \
  --prefix nightly/ --auth-mode login --query '[].{name:name,created:properties.creationTime}' -o table
az storage blob download --account-name "$BLOB_ACCOUNT" --container-name postgres-backups \
  --name '<nightly/selected-archive.tar.gz>' --file "$restore_dir/database.tar.gz" --auth-mode login

tar -xOzf "$restore_dir/database.tar.gz" migrations.csv
tar -xOzf "$restore_dir/database.tar.gz" counts.csv
tar -xOzf "$restore_dir/database.tar.gz" app.dump > "$restore_dir/app.dump"
pg_restore --list "$restore_dir/app.dump"
```

Use PostgreSQL 17 or a compatible newer client and target. Review the archive table of contents before recovery. The migration manifest identifies the schema revision needed for the reload.

## 2. Prepare a fresh target

- **Supabase**. Provision a separate, private project. Disable signups and keep application traffic, outbound mail and workers disconnected. Apply the repository migrations through the versions in `migrations.csv` using the [hosted database guide](../database/hosted-deployment.md). Use the project owner's `postgres` session-pooler URL on port 5432 with `sslmode=verify-full` and the pooler trust bundle. The restore requires authority to alter app tables and insert into `auth.users` and `auth.identities`.
- **Local PostgreSQL**. Start a disposable PostgreSQL instance with the PostgreSQL and GoTrue versions pinned in Compose. Initialize the Auth schema with GoTrue's migrations, then replay NustVerse migrations to the archived versions. The Compose stack handles these prerequisites and records the migration versions automatically. With a plain Postgres instance, use the Compose bootstrap and migration runner to create the same roles, extensions, Auth tables and migration history. Keep the target on loopback or in an isolated Docker network.

The target needs the exact migration versions and table list in the bundle, with only migration-provided defaults in `public.roles`, `public.platform_settings` and `public.app_settings`. The script reloads those defaults from the backup. Confirm the target URL points to the recovery database before running the script.

## 3. Restore and verify

From the repository root, set `PGSSLROOTCERT` to the pooler CA bundle for a hosted target. Enter the connection string privately. Use the exact pooler hostname and include `?sslmode=verify-full` for Supabase.

```bash
read -rs -p 'Fresh target PostgreSQL URL: ' RESTORE_DATABASE_URL
printf '\n'
export RESTORE_DATABASE_URL
infra/k8s/base/db-backup/restore.sh "$restore_dir/database.tar.gz"
unset RESTORE_DATABASE_URL
```

The script checks the checksums and reloads the application data through the archive's data entries. It restores Auth users first, revalidates all app foreign keys, restores trigger modes, and checks every recorded table count. A failed check aborts the data transaction. Schema, runtime grants and Auth-side application triggers come from migration replay. The DDL in the custom archive is available for schema inspection and incident analysis.

1. Record the script exit status and the `tables_verified` output. Compare the archived and restored counts for `auth.users`, `public.profiles`, `public.resources`, `public.resource_files`, and `app_private.content_check_jobs`. A count mismatch fails the drill.
2. Set the restored project's Auth hook, redirect URLs, signing settings and runtime-role passwords using the [AKS runbook](AZURE_AKS.md). Use a drill inbox and a designated synthetic account to verify GoTrue email/password sign-in, profile and published resource reads. Check that old sessions are rejected and a new confirmation or reset link can be issued.
3. Restore the paired MinIO snapshot into private clean and quarantine buckets. Compare every restored `public.resource_files` object reference with its bucket and object key. Record missing bytes or metadata and keep affected resources private until reconciled. Validate a signed download from the clean bucket and that quarantine remains inaccessible to clients.
4. Review pending checks, outbox rows and email deliveries before enabling workers. Use isolated mail during drills. For production recovery, the incident owner approves traffic and workers after database, object and Auth verification.

## Quarterly recovery drill

The database owner and deployment owner run steps 1 through 3 in a private disposable target each quarter and after a major PostgreSQL or Auth upgrade. Record the backup date and age, archive and MinIO snapshot names, target versions, elapsed restore time, count results, test account and file-check outcomes, and any data gap against the selected restore point. Record only the test result and omit user data and credentials. Assign an owner and follow-up date for each failure, then remove the drill database and downloaded archives.

For a local regression check against the running Compose Postgres, run `python3 infra/tests/database_backup.py`. It reads the source and restores into a disposable Docker target. The integration check verifies per-table counts, Auth scoping, referential integrity, rollback and refusal to overwrite a populated target.
