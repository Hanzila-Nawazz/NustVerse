#!/bin/sh
set -eu
: "${ACR_LOGIN_SERVER:?}" "${RELEASE_SHA:?}" "${NV_API_HOST:?}" "${NV_STORAGE_HOST:?}"
: "${NV_CLIENT_HOST:?}" "${NV_WEB_HOST:?}" "${SUPABASE_PROJECT_HOST:?}" "${LETSENCRYPT_EMAIL:?}"
for host in "$ACR_LOGIN_SERVER" "$NV_API_HOST" "$NV_STORAGE_HOST" "$NV_CLIENT_HOST" "$NV_WEB_HOST" "$SUPABASE_PROJECT_HOST"; do
  if ! printf '%s\n' "$host" | grep -Eq '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]+$'; then
    echo 'Invalid deployment hostname' >&2
    exit 1
  fi
done
test "$NV_API_HOST" != "$NV_STORAGE_HOST"
printf '%s\n' "$ACR_LOGIN_SERVER" | grep -Eq '\.azurecr\.io$'
printf '%s\n' "$RELEASE_SHA" | grep -Eq '^[a-f0-9]{40}$'
printf '%s\n' "$LETSENCRYPT_EMAIL" | grep -Eq '^[a-zA-Z0-9_.+%-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$'

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp -R "$root/base" "$root/overlays" "$stage/"
for file in "$stage/base/settings.yml" "$stage/overlays/aks/ingress.yml" "$stage/overlays/aks/web.yml" "$stage/overlays/aks/kustomization.yaml"; do
  sed -i \
    -e "s/registry\.example\.invalid/$ACR_LOGIN_SERVER/g" \
    -e "s/reviewed-release/$RELEASE_SHA/g" \
    -e "s/api\.example\.invalid/$NV_API_HOST/g" \
    -e "s/files\.example\.invalid/$NV_STORAGE_HOST/g" \
    -e "s/app\.example\.invalid/$NV_CLIENT_HOST/g" \
    -e "s/web\.example\.invalid/$NV_WEB_HOST/g" \
    -e "s/project\.example\.invalid/$SUPABASE_PROJECT_HOST/g" \
    -e "s/ops@example\.invalid/$LETSENCRYPT_EMAIL/g" \
    "$file"
done
# The public MinIO image is no longer pullable; AKS uses a copy pushed to ACR (see docs/deploy/AZURE_AKS.md).
sed -i "s#quay\.io/minio/minio:#$ACR_LOGIN_SERVER/mirror/minio:#g" "$stage/base/stateful.yml"
# A Job's pod template is immutable. Each release gets its own one-shot execution.
sed -i "s/^  name: minio-init$/  name: minio-init-$RELEASE_SHA/" "$stage/base/minio-init.yml"
kubectl kustomize "$stage/overlays/aks"
