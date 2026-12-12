#!/bin/sh
set -eu
: "${RCLONE_CONFIG_BLOB_SAS_URL:?}"
stamp=$(date -u '+%Y-%m-%dT%H%M%SZ')
destination="blob:minio-backups/nightly/$stamp"
for bucket in "$STORAGE_CLEAN_BUCKET" "$STORAGE_QUARANTINE_BUCKET" "${STORAGE_AVATAR_BUCKET:-avatars}"; do
  rclone copy "source:$bucket" "$destination/$bucket" --transfers 2 --checkers 2 \
    --azureblob-upload-concurrency 2 --retries 3 --stats 0 --log-level ERROR
done
printf '%s\n' "$stamp" | rclone rcat "$destination/COMPLETE" --log-level ERROR
printf 'MinIO snapshot completed at %s\n' "$stamp"
