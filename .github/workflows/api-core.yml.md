# `.github/workflows/api-core.yml`

Read-only PR/workflow-dispatch API validation. Pinned checkout and setup-node actions, Node 24.22.3, sequential npm ci/lint/typecheck/coverage/build/standalone smoke, optional disposable Docker integration. No deployment.

API features extends the same sequential CI to all 110 operations. Manual integration also runs the
fresh local MinIO finalization proof after PostgreSQL; ordinary coverage remains independent of Docker.
