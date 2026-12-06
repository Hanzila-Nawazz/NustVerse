# Dump one consistent PostgreSQL snapshot

Run `dump.sh <absolute-output-path>` with `BACKUP_DATABASE_URL` as a PostgreSQL URI without query parameters. libpq receives the TLS mode and root CA from the environment. With `verify-full`, require the Supabase pooler hostname and port 5432. Use read-only transactions. Export one snapshot for the custom-format dump of `public` and `app_private`, the selected `auth.users` fields, the migration versions and the table counts.

Keep durable Auth IDs and account fields, clear outstanding token fields and omit other Auth tables. Give the compressed bundle fixed member names and include SHA-256 checksums. Publish the file only after all steps succeed. Keep credentials and row data out of logs. Verify the dump, restore and TLS hostname rejection with the local round-trip test.
