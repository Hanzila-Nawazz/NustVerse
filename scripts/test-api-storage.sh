#!/usr/bin/env bash
# Own fresh loopback container only; no existing storage or hosted services.
set -euo pipefail
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
storage_name="nustverse-api-storage-$$"
cleanup() { docker rm -f "$storage_name" >/dev/null 2>&1 || true; }
trap cleanup EXIT
storage_access=nustverse-test
storage_secret=$(node -e 'process.stdout.write(require("node:crypto").randomBytes(24).toString("hex"))')
docker run -d --name "$storage_name" -p 127.0.0.1::9000 -e "MINIO_ROOT_USER=$storage_access" -e "MINIO_ROOT_PASSWORD=$storage_secret" quay.io/minio/minio:RELEASE.2025-09-07T16-13-09Z server /data >/dev/null
storage_port=$(docker port "$storage_name" 9000/tcp)
export API_TEST_STORAGE_URL="http://$storage_port"
export API_TEST_STORAGE_ACCESS="$storage_access"
export API_TEST_STORAGE_SECRET="$storage_secret"
export LOCAL_STORAGE_INTEGRATION=true
for _ in {1..60}; do
  if curl --silent --fail "$API_TEST_STORAGE_URL/minio/health/ready" >/dev/null; then break; fi
  sleep 0.2
done
cd "$repo_dir/frontend"
if [[ "${API_TEST_COVERAGE:-false}" == true ]]; then
  bash "$repo_dir/scripts/test-api-core.sh"
else
  npm exec -- vitest run tests/storage-live.test.ts
fi
