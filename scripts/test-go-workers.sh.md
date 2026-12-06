# `scripts/test-go-workers.sh`

Run shared package and worker integration coverage sequentially against disposable PostgreSQL and
JetStream containers with loopback-only bindings. Give the shared outbox tests their own `pkg_test`
database, and replay the versioned migrations for each worker in `nustverse_workers_test`. Run all
shared tests with local integration enabled so the outbox, JetStream and settings signal checks run
under the race detector. Run the tagged file and notification worker suites with the same coverage and
race checks. Remove the run's containers on exit.

Revoke runtime Auth schema usage after each migration replay. Use owner connections for synthetic data setup and assertions. Run the two repositories as `nustverse_scanner` and `nustverse_notification`.
