# Restore the database archive

Run `restore.sh <archive-path>` with `RESTORE_DATABASE_URL` pointing to a fresh target initialized with the archived migration versions and a compatible managed Auth schema. Check the bundle, migration versions and table scope. Use the migration-owned app DDL, copy durable Auth users, reconstruct email identities, and use pg_restore's custom archive data entries for the app schemas.

Guard against existing operational rows. Reload migrated lookup defaults from the backup. While reloading data, suppress app-owned user triggers and defer validation by dropping and recreating app foreign keys. Reinstate trigger modes, validate constraints and check recorded table counts before committing. Verify a successful round trip, rejection of a populated target, and transaction rollback when one measured count is wrong.
