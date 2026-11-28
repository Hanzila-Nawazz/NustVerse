# `infra/nats/nats.conf`

## Server configuration
NATS2.10+ with JetStream enabled, listen4222, internal monitor8222; store_dir /data/jetstream,
max_memory_store64MiB, max_file_store256MiB for local laptop. No host ports. Supply local credentials
through env/config secret file, separate producer/consumer permissions as deployment gate; no passwords
in committed file. Worker startup provisions NUSTVERSE_EVENTS subjects nustverse.>, LimitsPolicy,
file storage, seven-day max age and two-minute MsgID dedup; finite stream byte cap<=256MiB with
DiscardNew so full durable storage rejects publish and retains undelivered DB outbox for retry.
Durables file-check-worker filter nustverse.resource.check_requested, notification-worker filter
nustverse.resource.status_changed; custom prefix changes all producers/consumers together.
At-least-once transport; DB job/delivery uniqueness is authoritative. Test local restart/prefix/redelivery/
full-stream failure. No remote NATS/cloud calls in this phase.
