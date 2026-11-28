# `frontend/tests/storage-live.test.ts`

Opt-in LOCAL_STORAGE_INTEGRATION test on the runner-created loopback MinIO. Use env credentials, prove MIME signing/private reads/ETag copies/expiry and an actual in-flight overwrite after pinning; verify clean-only GET. Never contact a nonloopback host.
