# `services/pkg/events/nats_test.go`

## Test contract
Implement tests for sibling `nats.go` using Go testing and synthetic local fixtures.
No hosted service, real student data, secrets or production SMTP. Use standard-library fakes and local
loopback listeners; explicitly gated integration may use disposable local Docker only.

- Unit tests (`nats_test.go`):
  - `SubjectForTopic` rejects `""`, `"resource.*"`, `"resource.>"`, `"resource..changed"`, `".resource"`, and `"resource changed"`; accepts `"resource.check_requested"` -> `"nustverse.resource.check_requested"`.
  - `EventEnvelope` + `ResourceStatusChangedPayload` and `ResourceCheckRequestedPayload` JSON round-trip matches `app_private.enqueue_workflow_event()` (`from`, `to`, `uploader_id`, `offering_id`, `revision_id` and `revision_id` including nullable fields).
  - `ConsumeLoop` unit test with mock `jetstream.Msg` verifies `nil` calls `DoubleAck()`, `ErrPoisonMessage` or invalid JSON calls `Term()`, transient error calls `NakWithDelay()`, and cancelling `ctx` exits `nil` after finishing in-flight messages.
- Integration test (disposable NATS JetStream server in CI):
  - Duplicate `Publish` calls with identical `EventID` are deduplicated by `NUSTVERSE_EVENTS`; two concurrent pull consumers sharing `DurableName` exercise redelivery with DB idempotency; transport is at least once.

Run with the owning module's go build/vet/test gates. Worker coverage is measured independently,>=60%;
shared packages are included in CI coverage reports. Assert externally meaningful behavior and error/cleanup
outcomes, not private implementation line order. No skipped tests presented as passed.

## Runtime settings

The disposable NATS integration includes settings.changed delivery from a JetStream publisher to a separate worker client.
