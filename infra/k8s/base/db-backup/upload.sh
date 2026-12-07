#!/bin/sh
set -eu

trap 'status=$?; if [ "$status" -ne 0 ]; then printf "database-backup status=failed phase=upload exit=%s\n" "$status" >&2; fi' EXIT
: "${RCLONE_CONFIG_BLOB_SAS_URL:?Set the Blob SAS URL}"
: "${BACKUP_POD_UID:?Set the backup pod UID}"
case "$RCLONE_CONFIG_BLOB_SAS_URL" in
  https://*.blob.core.windows.net/postgres-backups\?*) ;;
  *) exit 2 ;;
esac
archive=${1:?Provide a backup archive}
test -s "$archive"
stamp=$(date -u '+%Y-%m-%dT%H%M%SZ')
blob="nightly/$stamp-$BACKUP_POD_UID.tar.gz"
# Limit upload buffers. Keep provider diagnostics out of logs in case they contain a SAS.
rclone copyto "$archive" "blob:postgres-backups/$blob" --immutable --no-traverse \
  --azureblob-upload-cutoff 16Mi --azureblob-chunk-size 4Mi --azureblob-upload-concurrency 2 \
  --retries 3 --stats 0 > /dev/null 2>&1
printf 'database-backup status=complete phase=upload blob=%s\n' "$blob"
