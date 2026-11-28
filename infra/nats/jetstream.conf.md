# `infra/nats/jetstream.conf`

Reference note, not a second broker config. Implement nats.conf.md, which owns the
full server configuration. Compose mounts only nats.conf. Stream/consumer objects
are provisioned by services/pkg/events/nats.go, not NATS server configuration.
NUSTVERSE_EVENTS covers nustverse.> with LimitsPolicy, FileStorage, MaxAge=7d,
duplicate window=2m, replicas=1 for this local stack. A replicated production broker
and stream provisioning policy need separate deployment verification.
Durables: file-check-worker on nustverse.resource.check_requested, AckWait=3m;
notification-worker on nustverse.resource.status_changed, AckWait=30s.
Both use explicit pull acknowledgments, MaxDeliver=5, MaxAckPending=32 by default.
Custom NATS_SUBJECT_PREFIX must be used by publishers and consumer filters together.
