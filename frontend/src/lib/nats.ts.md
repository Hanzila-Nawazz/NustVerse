# `frontend/src/lib/nats.ts`

## Exports and dependencies
Import server-only, nats, db and config. Export interface EventEnvelope {event_id:string;topic:string;
entity_id:string;payload:object;created_at:string}; getNats():Promise<NatsConnection>,
subjectForTopic(topic:string):string, publishEvent(event:EventEnvelope):Promise<void>,
relayCommittedEvents(eventIds:string[]):Promise<number>, closeNats():Promise<void>.
Publish existing event_outbox rows only after commit to NUSTVERSE_EVENTS using Nats-Msg-Id=event_id;
await JetStream PubAck <=2s. Prefix default nustverse; reject wildcard/empty topic segments.
Exact topics resource.check_requested (entity_id=file_check_jobs.id, payload revision_id),
resource.status_changed (entity_id=resources.id, payload from/to/uploader_id/offering_id/revision_id).
Never invent inline job payloads or duplicate transactionally generated events. On successful PubAck update
event_outbox.delivered_at idempotently; failure leaves pending for the notification-worker durable relay.
No background polling in Next request handlers, no response dependency on a live broker after commit.
No build-time connections, reconnect with bounded backoff; stream provisioning is local infra/Go startup.
Tests: TypeScript/Go JSON fixture parity, custom prefix, duplicate MsgID, broker-down accepted submit,
crash after PubAck before DB update, relay races with worker safe through consumer DB idempotency.

Closed connections are replaced on a later request after bounded reconnect attempts are exhausted. Concurrent callers share the replacement promise. No background connection is opened during import.

Infra correction: nats.js receives URL.host plus explicitly percent-decoded user/pass options.
Passing credential-bearing URL text to its server parser misreads a numeric password prefix as a port.
For tls: URLs supply tls:{} so certificate verification stays enabled. Never log those options.
