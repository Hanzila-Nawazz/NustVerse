# Local SRS integration acceptance

Verified 29 November 2026 on `test/kong-srs-integration`, starting at `c8997b2`.
This is backend-only acceptance against local Docker, with real Auth, PostgreSQL, Kong, Redis,
NATS, MinIO, ClamAV and Mailpit. No hosted service, deployment or real student data was used.
The submitted SRS file is an index; requirement IDs follow the approved project context and
[endpoint inventory](../../blueprint/ENDPOINTS.md).

## Results

| Check | Verified result |
| --- | --- |
| Full HTTP flow suite | 612 assertions in 1,019.1s; all 108 public operations succeeded; no missing operation |
| Private operations | Both readiness and Auth hook blocked by Kong; private readiness verified internally |
| Bearer denials | 99 protected operation checks rejected missing credentials |
| Shared-course regression | 106 additional HTTP assertions against the rebuilt API image |
| API unit and disposable SQL suite | 381 passed; one SDK storage case skipped in this invocation |
| Separate real SDK storage suite | The skipped MinIO case passed separately, including in-flight overwrite isolation |
| API lint/typecheck/build | Passed; final slim API image ran `npm run build` successfully |
| All three Go modules | Sequential build, vet, tests and race checks passed after the fix |
| Infrastructure | Eight offline tests, real GoTrue/all 15 migration replay and runtime permission denials passed |
| Gateway fault checks | Real rates, spoofed IPs, CORS/private paths, Redis503/recovery and persisted counters passed |

| Coverage target | Statements | Branches | Functions | Lines |
| --- | --- | --- | --- | --- |
| API with restricted runtime SQL role | 93.53% | 89.40% | 88.04% | 94.38% |
| Shared Go package, unit/race | 85.0% | n/a | n/a | n/a |
| File worker, unit/race | 79.8% | n/a | n/a | n/a |
| Notification worker, unit/race | 78.7% | n/a | n/a | n/a |

Disposable full-migration SQL/NATS integration coverage: file worker 81.8%, notification worker 80.7%.
Every applicable coverage gate exceeds 60%. These measurements are local; no remote CI run is claimed.

## Functional evidence

| Requirements | Live behavior |
| --- | --- |
| AUTH1-5, PROF1-6 | Actual registration, provider password/domain enforcement, unconfirmed login denial, Mailpit confirmation, password login, refresh/logout, profile onboarding/privacy and batch/support correction |
| CAT1-6, ADM1-4 | Dynamic catalogue CRUD/links/merge, all four draft-linked missing-option types, moderator-to-admin decisions, reasoned decline, roles/scopes/suspensions/appeals and audited actions |
| UPL1-8, CHK1-7 | Signed PNG/PDF/DOCX/PPTX/XLSX/JPG/ZIP uploads, actual 10m PUT expiry, pinned-byte finalization/replay/deletion, real AV/hash, first 50 document pages, exact/title duplicates, rejection cleanup and four-attempt outage recovery |
| MOD1-7, RES1-7 | No self-publication, out-of-scope and escalated denials, changes/rejection/replacement retries, clean preview/download, related resources, reversible bookmarks/votes, three distinct reports hiding search results, restoration/archive/removal |
| SRCH1-9 | Code/alias search, combined filters and format filters, metadata refresh, page50 text search and immediate exclusion of hidden resources; optional analytics list access |
| NOTF1-6, ADM5 | Follower inbox/read ownership, unread/read-all, actual decision emails, opt-out preserving inbox without creating email delivery, real daily summary and repeated-tick idempotency, admin statistics |
| SEC, REL, MNT | Real gateway authorization/rate/failure paths, durable jobs/events and retry recovery; separate SQL concurrency/security tests, OpenAPI operation accounting, builds and coverage |

The 72h moderation boundary uses a timestamp adjustment on one synthetic resource. All subsequent
review decisions still use HTTP. A temporary notification worker receives a due digest hour through
the existing environment setting and is removed in `finally`; the persistent configuration is preserved.
Scanner outage testing stops only local ClamAV and restores it in `finally`. The final stack has 12 healthy
services and 3 successful init jobs. Normal upload TTL remains 10m. Synthetic acceptance records remain.

## Bugs corrected

- Rejected pinned uploads previously retained their original signed-ingress object. The worker now
  deletes all original ingress copies before checked copies. A source-delete outage preserves checked
  bytes for retry, and unrelated objects remain intact. Unit regression failed before the fix; live
  spoof/EICAR/duplicate probes now verify actual object absence in both private buckets.
- Course/programme linking previously imposed a same-school restriction contrary to the approved
  explicit shared-course design. The API now locks and verifies both records independently, preserving
  their parent schools and administrator/audit controls. SQL and HTTP regressions verify immediate
  moderator access after linking and denial after unlinking.
- Document acceptance distinguishes intentional trigram search fallback from extraction limits.
  Exactly 50 pages and absence of page51 are verified in stored extracted text; page50 is searchable.

All migration files, table/column names, public routes, environment contracts and secrets remain unchanged.

## Repeat locally

Follow the [infrastructure runbook](../../infra/README.md) first. Run one heavy job at a time.
Use the repository's supported Node 24 and Go 1.24+ toolchains.

```sh
python3 infra/tests/srs_flows.py --report /tmp/nustverse-srs-flows.json
python3 infra/tests/srs_flows.py --catalogue-sharing-only
python3 infra/tests/gateway.py
API_TEST_ROLE=nustverse_api API_TEST_COVERAGE=true bash scripts/test-api-core.sh
bash scripts/test-api-storage.sh
bash scripts/check-go-workers.sh
bash scripts/test-go-workers.sh
```

The full flow runner enforces successful operation accounting. The bounded sharing mode deliberately
reports only its narrower scope. No security counters are cleared; expiry and rate waits are real.
Keep the Redis outage runner separate from the full flow runner.

## Remaining release gates

Production TLS/key rotation, refreshed AV signatures, the future consumer's confirmation page,
quarantine lifecycle for abandoned/late in-flight PUTs, separately approved configurable search weights,
the previously recorded MinIO parser advisory, representative 20k-resource/200-user load and backup/restore
rehearsal remain open. This phase proves local functional flows and fault recovery; it does not establish
the SRS production availability, capacity, latency, backup retention or recovery targets.
