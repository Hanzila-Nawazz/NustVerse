# `frontend/tests/avatar-storage.test.ts`

Mocked MinIO client tests for the avatar storage helpers: quarantine HEAD with stored type and a 422 for a missing key, ETag-conditioned copy into the clean bucket with 409/422/503 mapping, a bounded clean prefix read, and clean inline signing with the image content type and a 300 second ceiling. The disposable MinIO proof lives in storage-live.test.ts.
