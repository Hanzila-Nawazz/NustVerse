#!/bin/sh
set -eu
umask 077
: "${MINIO_ENDPOINT_URL:?}" "${MINIO_ROOT_USER:?}" "${MINIO_ROOT_PASSWORD:?}"
: "${MINIO_API_ACCESS_KEY:?}" "${MINIO_API_SECRET_KEY:?}" "${MINIO_SCAN_ACCESS_KEY:?}" "${MINIO_SCAN_SECRET_KEY:?}"
: "${MINIO_CONTENT_ACCESS_KEY:?}" "${MINIO_CONTENT_SECRET_KEY:?}"
: "${STORAGE_QUARANTINE_BUCKET:?}" "${STORAGE_CLEAN_BUCKET:?}"
STORAGE_AVATAR_BUCKET="${STORAGE_AVATAR_BUCKET:-avatars}"
for bucket in "$STORAGE_QUARANTINE_BUCKET" "$STORAGE_CLEAN_BUCKET" "$STORAGE_AVATAR_BUCKET"; do
  case "$bucket" in *[!a-z0-9-]*|'') echo 'Invalid bucket name' >&2; exit 1 ;; esac
done
[ "$STORAGE_QUARANTINE_BUCKET" != "$STORAGE_CLEAN_BUCKET" ]
[ "$STORAGE_AVATAR_BUCKET" != "$STORAGE_QUARANTINE_BUCKET" ]
[ "$STORAGE_AVATAR_BUCKET" != "$STORAGE_CLEAN_BUCKET" ]
[ "$MINIO_API_ACCESS_KEY" != "$MINIO_SCAN_ACCESS_KEY" ]
[ "$MINIO_API_ACCESS_KEY" != "$MINIO_ROOT_USER" ]
[ "$MINIO_SCAN_ACCESS_KEY" != "$MINIO_ROOT_USER" ]
[ "$MINIO_CONTENT_ACCESS_KEY" != "$MINIO_ROOT_USER" ]
[ "$MINIO_CONTENT_ACCESS_KEY" != "$MINIO_API_ACCESS_KEY" ]
[ "$MINIO_CONTENT_ACCESS_KEY" != "$MINIO_SCAN_ACCESS_KEY" ]
attempt=0
until mc alias set local "$MINIO_ENDPOINT_URL" "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null 2>&1 &&
      mc ready local >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 60 ]; then
    echo 'MinIO did not become ready with the configured credentials and CA' >&2
    exit 1
  fi
  sleep 1
done
for bucket in "$STORAGE_QUARANTINE_BUCKET" "$STORAGE_CLEAN_BUCKET" "$STORAGE_AVATAR_BUCKET"; do
  mc mb --ignore-existing "local/$bucket" >/dev/null
  mc anonymous set none "local/$bucket" >/dev/null
done
q="arn:aws:s3:::$STORAGE_QUARANTINE_BUCKET"
c="arn:aws:s3:::$STORAGE_CLEAN_BUCKET"
a="arn:aws:s3:::$STORAGE_AVATAR_BUCKET"
cat > /tmp/api-policy.json <<JSON
{"Version":"2012-10-17","Statement":[
{"Effect":"Allow","Action":["s3:GetBucketLocation","s3:ListBucket"],"Resource":["$q","$c"]},
{"Effect":"Allow","Action":["s3:PutObject","s3:GetObject","s3:DeleteObject"],"Resource":["$q/*"]},
{"Effect":"Allow","Action":["s3:GetObject","s3:DeleteObject"],"Resource":["$c/*"]},
{"Effect":"Allow","Action":["s3:GetObject","s3:PutObject","s3:DeleteObject"],"Resource":["$a/*"]}]}
JSON
cat > /tmp/scan-policy.json <<JSON
{"Version":"2012-10-17","Statement":[
{"Effect":"Allow","Action":["s3:GetBucketLocation","s3:ListBucket"],"Resource":["$q","$c"]},
{"Effect":"Allow","Action":["s3:GetObject","s3:DeleteObject"],"Resource":["$q/*"]},
{"Effect":"Allow","Action":["s3:GetObject","s3:PutObject","s3:DeleteObject"],"Resource":["$c/*"]}]}
JSON
cat > /tmp/content-policy.json <<JSON
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["s3:GetObject"],"Resource":["$c/*"]}]}
JSON
mc admin policy create local content-check /tmp/content-policy.json >/dev/null
mc admin user add local "$MINIO_CONTENT_ACCESS_KEY" "$MINIO_CONTENT_SECRET_KEY" >/dev/null
mc admin policy attach local content-check --user "$MINIO_CONTENT_ACCESS_KEY" >/dev/null
mc admin policy create local next-api /tmp/api-policy.json >/dev/null
mc admin policy create local file-check /tmp/scan-policy.json >/dev/null
mc admin user add local "$MINIO_API_ACCESS_KEY" "$MINIO_API_SECRET_KEY" >/dev/null
mc admin user add local "$MINIO_SCAN_ACCESS_KEY" "$MINIO_SCAN_SECRET_KEY" >/dev/null
mc admin policy attach local next-api --user "$MINIO_API_ACCESS_KEY" >/dev/null
mc admin policy attach local file-check --user "$MINIO_SCAN_ACCESS_KEY" >/dev/null
if [ -n "${MINIO_BACKUP_ACCESS_KEY:-}${MINIO_BACKUP_SECRET_KEY:-}" ]; then
  : "${MINIO_BACKUP_ACCESS_KEY:?}" "${MINIO_BACKUP_SECRET_KEY:?}"
  [ "$MINIO_BACKUP_ACCESS_KEY" != "$MINIO_ROOT_USER" ]
  [ "$MINIO_BACKUP_ACCESS_KEY" != "$MINIO_API_ACCESS_KEY" ]
  [ "$MINIO_BACKUP_ACCESS_KEY" != "$MINIO_SCAN_ACCESS_KEY" ]
  [ "$MINIO_BACKUP_ACCESS_KEY" != "$MINIO_CONTENT_ACCESS_KEY" ]
  cat > /tmp/backup-policy.json <<JSON
{"Version":"2012-10-17","Statement":[
{"Effect":"Allow","Action":["s3:GetBucketLocation","s3:ListBucket"],"Resource":["$q","$c","$a"]},
{"Effect":"Allow","Action":["s3:GetObject"],"Resource":["$q/*","$c/*","$a/*"]}]}
JSON
  mc admin policy create local backup-reader /tmp/backup-policy.json >/dev/null
  mc admin user add local "$MINIO_BACKUP_ACCESS_KEY" "$MINIO_BACKUP_SECRET_KEY" >/dev/null
  mc admin policy attach local backup-reader --user "$MINIO_BACKUP_ACCESS_KEY" >/dev/null
  rm /tmp/backup-policy.json
fi
rm /tmp/api-policy.json /tmp/scan-policy.json /tmp/content-policy.json
echo 'Private buckets and separate runtime policies ready'
