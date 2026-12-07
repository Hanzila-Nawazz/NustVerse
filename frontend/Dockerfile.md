# `frontend/Dockerfile`

Canonical API image is infra/docker/frontend.Dockerfile.md, root build context.
If this convenience target is generated, copy the same multi-stage contract exactly, no second divergent
Docker build or new public port. Node22 slim/alpine nonroot standalone Next runtime on 3000,
/api/v1/healthz probe, no UI/public directory assumption, all secrets runtime env. Prefer canonical infra file.
Test both paths only when a change requires both; prune dangling images after sequential local builds.

## API core phase clarification
API core implements identical convenience/canonical images with Node 24.22.3 alpine, matching the verified local supported runtime. The root .dockerignore excludes credentials/dependencies/build artifacts. No Docker image build is claimed in this phase.
