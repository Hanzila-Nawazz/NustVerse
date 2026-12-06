# `infra/tests/srs_flows.py`

Run `python3 infra/tests/srs_flows.py --report /tmp/nustverse-srs-flows.json` from the repository root
against the running local Compose stack. Use the existing local preflight/address validation and synthetic
fixtures. Never connect to a hosted database, external Auth/SMTP/storage, or fetch submitted links.

Every application operation goes through Kong on 127.0.0.1:8000. Real Supabase Auth confirmations and
decision mail use Mailpit; signed bytes use local MinIO. Real NATS workers, ClamAV, SQL grants/RLS and
search triggers remain enabled. Do not mint success responses, forge passed checks, disable limits,
clear security counters, or alter signed PUT expiry in the database. Normal 10m PUT expiry makes this
suite take at least ten minutes plus real rate-limit waits. `--short-upload-ttl` temporarily changes the PUT
lifetime to 15 seconds through the audited settings API, still waits for expiry, then restores its value.
`--catalogue-sharing-only` runs just real Auth/onboarding/catalogue setup and the explicit cross-school
sharing/scope-revocation regression. Its report names that scope.

Bootstrap SQL is limited to the synthetic initial catalogue, one audited synthetic administrator grant,
and a timestamp adjustment on one synthetic pending resource to exercise the 72h escalation boundary.
All subsequent catalogue/role/suspension/support/review/contribution actions use the HTTP API.
Read-only SQL and private SDK probes may verify durable attempt counts and physical object absence.
Keep synthetic records and all existing volumes. Never log credentials, provider bodies, tokens or signed URLs.

Acceptance contracts:

- Count successful executions by matching the live OpenAPI operation IDs; fail if any public
  operations is missing. Both private HTTP operations must be blocked by Kong. This count measures
  operation execution, not source coverage or proof of every possible input permutation.
- AUTH1-5: provider password/domain enforcement, denied unconfirmed login, mail confirmation, real
  password login/refresh/logout, enumeration-safe resend, onboarding and fresh role/suspension checks.
- PROF1-6/CAT1-6: dynamic catalogue CRUD/links/merge, normalized codes and aliases, public privacy,
  one batch self-change, admin support decisions, four draft-linked option types and staged resolution.
  Verify explicit administrator course/programme links across schools, unchanged parent schools,
  immediate grant/revocation of the programme moderator's authority, and audited membership changes.
- UPL1-8/CHK1-7: drafts, owner boundaries, metadata, idempotent submission, replacement/reapproval,
  quota preservation, all seven supported formats, actual signed PUT expiry and conditional finalization,
  ClamAV/SHA256, first-50-page PDF/DOCX/PPTX extraction and exact duplicate linkage.
  Rejecting malware/spoofs/duplicates must physically remove both ingress and checked copies. A real
  ClamAV outage must exhaust four attempts, preserve metadata in Check failed, and allow a new revision
  after daemon recovery. Stop only that local daemon, preserve its volume and restore it in `finally`.
- Change upload lifetime, scanner extraction pages, content thresholds and rejection email subject through the audited admin API.
  Observe the new policies with the services still running. Upload a clean PDF, a PDF with toxic text and
  a synthetic figure that exceeds the temporary image threshold. Verify consistent scores in the scoped
  queue and detail, private search and downloads while pending, scoped approval and rejection, audit
  history and the new email subject in Mailpit. Restore each setting after the cases.
- MOD1-7/RES1-7/SRCH1-9: scoped/no-self moderation, >72h escalation, changes/rejection retries,
  title similarity flags, search/filter/alias refresh, previews/downloads, related resources, reversible
  bookmarks/votes, distinct-report auto-hide, admin restoration/archive/removal and immutable audit reads.
- NOTF1-6/ADM1-5: course follows, actual inbox delivery, owner-only reads, unread count/read-all,
  real changes/rejection mail, preferences, account appeal, roles/scopes/suspensions, catalogue operations
  and admin summary lists. Set a due digest hour and minute via the admin API, check one delivery from
  the running scheduler, then restore both settings. Exercise the actual 15/day cap
  and rollback after the rejected 16th submission.

The optional report contains sanitized aggregate results only. A failed run exits nonzero and never claims
completion. Live flow assertions complement the unit/full-migration coverage gates; they do not replace
production TLS/key rotation, refreshed signatures, 20k-resource/200-user load or backup/restore rehearsal.

The complete run also exercises the local Auth email flow. The audited temporary auth rate setting is restored after the test.
