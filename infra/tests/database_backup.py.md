# Local database backup integration check

Run `python3 infra/tests/database_backup.py` with NustVerse Compose PostgreSQL running and pinned Compose PostgreSQL and GoTrue images cached. Read a backup from the running local source and initialize a disposable target with no external network. Replay the repository migrations after GoTrue initializes Auth. Use temporary credentials and clean up the test database and archives after the run.

Check row counts, valid foreign keys, scrubbed tokens, reconstructed email identities, refusal to overwrite populated tables, and rollback on a mismatched manifest. Verify a TLS dump using a temporary certificate and loopback host aliases. Reject a hostname mismatch and compare the restored Auth data and counts by taking a second snapshot.
