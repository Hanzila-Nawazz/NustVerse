# `frontend/vitest.config.ts`

Export defineConfig from vitest/config: resolve.alias @ to src, test.environment node,
include tests/**/*.test.ts, setupFiles:["tests/setup.ts"], fileParallelism:false, maxWorkers:1, testTimeout10000.
Use v8 coverage include src/**/*.ts (route handlers, middleware, all lib/domain helpers), exclude only .d.ts;
thresholds statements/branches/functions/lines each60, report text and lcov. No UI/jsdom setup.
Local integration suite tests/integration.test.ts gated by LOCAL_INTEGRATION=true and explicit loopback/
Docker-network URL allowlist; test script refuses hosted addresses. Never silently label skipped integration
as passed. Tests inject clients to prevent outbound requests. npm run test:coverage enforces thresholds.

## API core phase clarification
The Node test runner uses one worker and all src/**/*.ts for coverage, with only declarations excluded. server-only is aliased to an empty test marker. Integration is skipped unless explicitly enabled through the disposable local runner. Coverage never excludes deferred or low-coverage executable files.
