# PostgreSQL backup workload

The base CronJob `database-backup` is suspended. The AKS overlay enables it at 20:00 UTC daily and grants egress to the session pooler on TCP 5432 and Azure Blob on TCP 443. Keep the local overlay suspended. Forbid overlapping scheduled Jobs, stop after one hour and retain failed Job history.

Run a pinned PostgreSQL client init container and a pinned rclone upload container with read-only root filesystems and non-root user 10001. Mount both scripts from the base ConfigMap and use a bounded shared volume. The dump init container receives the `BACKUP_DATABASE_URL` key from `database-backup-auth`, verifies TLS against `supabase-db-ca`, and writes one complete archive. Give only the upload container the dedicated Blob SAS. The upload container publishes success only after the upload finishes. Logs identify failure by phase without printing secrets.

Render the base and both overlays. Validate the rendered schemas strictly and verify the base and local CronJobs are suspended while AKS enables it.
