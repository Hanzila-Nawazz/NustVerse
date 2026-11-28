import 'server-only';
import { connect, JSONCodec, type NatsConnection } from 'nats';
import { getConfig } from './config';
import { getPool } from './db';
export interface EventEnvelope { event_id: string; topic: string; entity_id: string; payload: object; created_at: string }
let connection: Promise<NatsConnection> | undefined;
export async function getNats(): Promise<NatsConnection> {
  if (connection) {
    const pending = connection;
    const existing = await pending;
    if (!existing.isClosed()) return existing;
    if (connection === pending) connection = undefined;
    return getNats();
  }
  const c = getConfig();
  const url = new URL(c.NATS_URL);
  connection = connect({ servers: url.host,
    ...(url.username ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } : {}),
    ...(url.protocol === 'tls:' ? { tls: {} } : {}), timeout: c.NATS_CONNECT_TIMEOUT, maxReconnectAttempts: 3, reconnectTimeWait: 500 }).catch(e => { connection = undefined; throw e; });
  return connection;
}
export function subjectForTopic(topic: string): string {
  if (!['resource.check_requested', 'resource.status_changed'].includes(topic)) throw new Error('Unsupported event topic');
  return `${getConfig().NATS_SUBJECT_PREFIX}.${topic}`;
}
export async function publishEvent(event: EventEnvelope): Promise<void> {
  const subject = subjectForTopic(event.topic);
  const js = (await getNats()).jetstream();
  const ack = await js.publish(subject, JSONCodec<EventEnvelope>().encode(event), { msgID: event.event_id, timeout: getConfig().NATS_PUBLISH_TIMEOUT });
  if (ack.stream !== getConfig().NATS_STREAM_NAME) throw new Error('Unexpected event stream');
}
export async function relayCommittedEvents(eventIds: string[]): Promise<number> {
  if (!eventIds.length) return 0;
  let delivered = 0;
  try {
    const { rows } = await getPool().query(`SELECT id AS event_id,topic,entity_id,payload,created_at FROM public.event_outbox WHERE id=ANY($1::uuid[]) AND delivered_at IS NULL ORDER BY created_at,id LIMIT 50`, [eventIds]);
    for (const row of rows) {
      try {
        await publishEvent({ event_id: row.event_id, topic: row.topic, entity_id: row.entity_id, payload: row.payload, created_at: new Date(row.created_at).toISOString() });
        const result = await getPool().query('UPDATE public.event_outbox SET delivered_at=now() WHERE id=$1 AND delivered_at IS NULL', [row.event_id]);
        delivered += result.rowCount ?? 0;
      } catch { break; } // Durable worker relay owns retry, including PubAck/update crashes.
    }
  } catch { /* A committed write remains accepted during broker/DB outage. */ }
  return delivered;
}
export async function closeNats(): Promise<void> { const c = connection; connection = undefined; if (c) { try { await (await c).drain(); } catch { /* Already closed. */ } } }
