# `scripts/test-api-storage.sh`

Create one fresh loopback MinIO container with random synthetic credentials, run `storage-live.test.ts`,
and remove the container with an EXIT trap. With `API_TEST_COVERAGE=true`, run the full API coverage
suite through `test-api-core.sh` with the storage fixture enabled alongside disposable PostgreSQL, Redis
and NATS. Use the cached or pulled MinIO image `RELEASE.2025-09-07T16-13-09Z`. Preserve existing stores
and volumes.
