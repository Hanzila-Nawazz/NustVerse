# `infra/tests/smoke.py`

Local-only Kong/Auth/Mailpit/MinIO acceptance helpers and executable baseline smoke suite.
Keep preflight validation and proxy-free loopback HTTP. Export the existing `request`, `sql`,
`confirmed_account`, `assert_stack_healthy`, `native_auth_checks` and `file_workflow` helpers for the
broader SRS suite. Preserve safe diagnostics with no credentials, tokens, signed URLs or raw provider bodies.
`sql(statement, scalar=False)` optionally uses unaligned tuple-only output for exact scalar assertions;
never match counts against formatted psql output containing a `(1 row)` footer.

`confirmed_account(label)` must register a unique synthetic account, confirm its real Mailpit email,
then log in with its real generated password and return that session. For the student label, assert
login before confirmation is denied. Receiving tokens from verification alone does not prove login.

`file_workflow(token, admin_token)` must upload a real random PNG and a spare file to MinIO, finalize
the PNG at once, overwrite its source through the still-valid link and prove the pinned bytes are
unchanged, reject early deletion, wait for both actual signed PUT expiries, reject expired PUT replay
and remove the spare through HTTP. Never edit upload timestamps or skip scanning.
Use at most 30s per sleep. Check real ClamAV/SHA256, private reviewer preview, absence of a pending
download, publication and exact downloaded bytes, then audited hide/removal and inaccessible clean bytes.

Retain existing gateway denial inventory, JWT tamper/expiry, CORS, readiness and anonymous storage checks.
Verify private readiness for the Next API and all three workers.
Keep all existing and synthetic data volumes. The default expiry is 10m; retries respect real limits.

The reusable confirmed_account(label, domain="example.test") helper accepts an optional synthetic domain for focused domain-school lock acceptance. Its default and real local Mailpit confirmation/login behavior stay the same.
