# `frontend/tests/setup.ts`

## Test-only setup
Import vi from vitest. Mock the server-only marker package with an empty module so Node Vitest can import
server modules; this changes no production boundary. Real DB/Auth/NATS/Redis/MinIO dependencies are injected
per suite and never opened at import. Mock fetch by default to fail unexpected network calls; explicitly
allow only loopback/Docker fixture transports in LOCAL_INTEGRATION mode after validating their addresses.
Clear mocks between tests without clearing state inside a single workflow scenario. Never load real .env.local
or production credentials. Unit and integration skip state is reported accurately.
