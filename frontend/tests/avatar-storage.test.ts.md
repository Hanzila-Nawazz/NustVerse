# `frontend/tests/avatar-storage.test.ts`

Mocked MinIO client tests for the avatar storage helpers: quarantine HEAD with stored type and a 422 for a missing key, ETag-conditioned copy into the avatar bucket with 409/422/503 mapping, a bounded avatar prefix read, avatar-bucket inline signing with the image content type and a 300 second ceiling, and rejection of an avatar bucket name shared with quarantine or clean storage. The disposable MinIO proof lives in storage-live.test.ts.
