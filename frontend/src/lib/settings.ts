import 'server-only';
import { getConfig } from './config';
import { getPool } from './db';
import { getNats } from './nats';
import { redisClient } from './redis';
import { AppError } from './errors';

export const settingDefaults = {
  'uploads.enabled': true, 'uploads.links_enabled': true, 'uploads.max_bytes': 26214400,
  'uploads.max_files': 5, 'uploads.url_seconds': 600, 'downloads.url_seconds': 300,
  'uploads.formats': ['pdf','docx','pptx','xlsx','jpg','png','zip'],
  'rate.public': 120, 'rate.auth': 10, 'rate.student': 120, 'rate.moderator': 120,
  'rate.administrator': 120, 'rate.search': 60, 'rate.signing': 60,
  'pagination.default': 20, 'pagination.max_size': 100, 'pagination.max_page': 500,
  'search.log_empty': false,
};
export type Settings = typeof settingDefaults;

const snapshotTTL = 10;
const cacheKey = () => `{${getConfig().REDIS_KEY_PREFIX}:settings}:snapshot`;
const generationKey = () => `{${getConfig().REDIS_KEY_PREFIX}:settings}:generation`;
const invalidate = "redis.call('INCR',KEYS[2]); return redis.call('DEL',KEYS[1])";
const fill = "if (redis.call('GET',KEYS[2]) or '') == ARGV[1] then return redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3]) end";
const subject = () => `${getConfig().NATS_SUBJECT_PREFIX}.settings.changed`;
let observed: Awaited<ReturnType<typeof getNats>> | undefined;
let observing = false;

function observeChanges(): void {
  if (observed && !observed.isClosed() || observing) return;
  observing = true;
  void getNats().then(nats => {
    nats.subscribe(subject(), { callback: err => { if (!err) void invalidateSettings(); } });
    observed = nats;
  }).catch(() => { /* Redis TTL covers broker outages and restarts. */ }).finally(() => { observing = false; });
}

export async function invalidateSettings(): Promise<void> {
  try { await (await redisClient()).eval(invalidate, 2, cacheKey(), generationKey()); }
  catch { /* The durable outbox and TTL both provide recovery. */ }
}

export async function getSettings(): Promise<Settings> {
  observeChanges();
  let generation: string | null = null;
  let cacheAvailable = false;
  try {
    const [cached, version] = await (await redisClient()).mget(cacheKey(), generationKey());
    if (cached) return JSON.parse(cached) as Settings;
    generation = version;
    cacheAvailable = true;
  } catch { /* PostgreSQL remains authoritative. */ }

  const keys = Object.keys(settingDefaults);
  const { rows } = await getPool().query<{ key: keyof Settings; value: Settings[keyof Settings] }>(
    'SELECT key,value FROM public.app_settings WHERE key=ANY($1::text[])', [keys],
  );
  if (rows.length !== keys.length) throw new AppError(503, 'dependency_unavailable');
  const snapshot = Object.fromEntries(rows.map(({ key, value }) => [key, value])) as Settings;
  if (cacheAvailable) {
    try {
      await (await redisClient()).eval(fill, 2, cacheKey(), generationKey(), generation ?? '', JSON.stringify(snapshot), snapshotTTL);
    } catch { /* The request can use its PostgreSQL snapshot. */ }
  }
  return snapshot;
}
