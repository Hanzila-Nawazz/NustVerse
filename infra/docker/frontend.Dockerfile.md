# `infra/docker/frontend.Dockerfile`

## Multi-stage API image
Root build context. Node22 alpine pinned supported patch image for deps, builder and runner.
Deps copies frontend/package.json/package-lock.json then npm ci --no-audit --no-fund. Builder copies only
frontend sources/config, NEXT_TELEMETRY_DISABLED=1, npm run build with no network services or secret ARGs.
Runner nonroot UID1001 copies .next/standalone and .next/static, plus traced swagger-ui-dist assets;
no public/ directory assumed. ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000.
CMD ["node","server.js"], expose3000 internally. Health via built-in Node fetch /api/v1/healthz, no curl.
No Go compilation, browser bundle pipeline, fonts or API rewrite args. Credentials runtime env only.
Test offline standalone startup/build, Swagger asset tracing, nonroot and healthcheck. One heavy image build
at a time then docker image prune -f. Never build without executable implementation/lockfile.

## API core phase clarification
Uses Node24.22.3 alpine, matching the verified API runtime. The infrastructure canonical build also removes
the npm download cache and Next build cache within their build layers to reduce temporary disk use.
Builder inherits the deps stage rather than copying node_modules to a duplicate layer.
The standalone runner contract remains identical to frontend/Dockerfile.

Disable package-install analytics so dependency installation contacts package registries only.
