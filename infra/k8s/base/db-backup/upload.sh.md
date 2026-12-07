# Upload the database archive

Run `upload.sh <archive-path>` with the HTTPS container-scoped `RCLONE_CONFIG_BLOB_SAS_URL` for `postgres-backups` and the Kubernetes `BACKUP_POD_UID`. Use rclone's Azure Blob remote to upload the complete archive to `nightly/<UTC-timestamp>-<pod-uid>.tar.gz`. Treat the result as immutable. The storage account expires this prefix after seven days. Log a machine-readable completion or failure status without exposing SAS parameters.
