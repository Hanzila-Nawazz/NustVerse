# `scripts/test-api-core.sh`

Start fresh PostgreSQL 17.12 on ephemeral loopback, replay all unchanged migrations with minimal Auth table, load synthetic fixture, run opt-in Vitest integration and remove container on exit. No existing volumes or database URLs accepted.
