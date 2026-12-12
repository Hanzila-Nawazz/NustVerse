import 'server-only';
import { Client, CopyConditions } from 'minio';
import * as http from 'node:http';
import * as https from 'node:https';
import { createHash, createHmac } from 'node:crypto';
import { getConfig } from './config';
import { AppError } from './errors';
import type { PresignedPut, FileFormat, DownloadDisposition } from './contracts';
let clients: { internal: Client; signing: Client } | undefined;
function getClients() {
  if (!clients) {
    const c = getConfig();
    const internal = new URL(`${c.STORAGE_USE_SSL ? 'https' : 'http'}://${c.STORAGE_ENDPOINT}`);
    const external = new URL(c.STORAGE_PUBLIC_ENDPOINT);
    const make = (url: URL) => {
      const transport = url.protocol === 'https:' ? https : http;
      const request: typeof http.request = ((...args: unknown[]) => {
        const req = Reflect.apply(transport.request,transport,args) as http.ClientRequest;
        const timer = setTimeout(() => req.destroy(new Error('Storage request deadline')),5000);
        req.once('close',() => clearTimeout(timer));
        return req;
      }) as typeof http.request;
      return new Client({ endPoint: url.hostname, port: Number(url.port || (url.protocol === 'https:' ? 443 : 80)), useSSL: url.protocol === 'https:', accessKey: c.STORAGE_ACCESS_KEY, secretKey: c.STORAGE_SECRET_KEY, region: c.STORAGE_REGION, transport: {request}, retryOptions:{disableRetry:true} });
    };
    clients = { internal: make(internal), signing: make(external) };
  }
  return clients;
}
function ttl(expiresAt: Date, max: number): number {
  const seconds = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > max) throw new AppError(422, 'validation_error');
  return seconds;
}
function validKey(key: string): void { if (!/^[a-f0-9-]{36}\/[a-f0-9-]{36}(?:\/[a-f0-9-]{36})?$/.test(key)) throw new AppError(422, 'validation_error'); }
const encode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const hmac = (key: string | Buffer, s: string) => createHmac('sha256', key).update(s).digest();
export async function createUpload(input: { key: string; byteSize: number; contentType: string; expiresAt: Date }): Promise<PresignedPut> {
  validKey(input.key);
  if (!Number.isInteger(input.byteSize) || input.byteSize < 1 || input.byteSize > 26214400 || !/^[\w.+-]+\/[\w.+-]+$/.test(input.contentType)) throw new AppError(422, 'validation_error');
  const c = getConfig();
  const seconds = ttl(input.expiresAt, 600);
  // SigV4 adapter: SDK presignedPutObject does not bind Content-Length/Content-Type.
  const url = new URL(c.STORAGE_PUBLIC_ENDPOINT);
  if (url.pathname !== '/' || url.search || url.username || url.password) throw new AppError(503, 'dependency_unavailable');
  const date = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = date.slice(0, 8);
  const scope = `${day}/${c.STORAGE_REGION}/s3/aws4_request`;
  const signed = 'content-length;content-type;host';
  const query: Record<string, string> = { 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${c.STORAGE_ACCESS_KEY}/${scope}`, 'X-Amz-Date': date, 'X-Amz-Expires': String(seconds), 'X-Amz-SignedHeaders': signed };
  const canonicalQuery = Object.keys(query).sort().map(k => `${encode(k)}=${encode(query[k])}`).join('&');
  const path = `/${encode(c.STORAGE_QUARANTINE_BUCKET)}/${input.key.split('/').map(encode).join('/')}`;
  const canonical = ['PUT', path, canonicalQuery, `content-length:${input.byteSize}\ncontent-type:${input.contentType}\nhost:${url.host}\n`, signed, 'UNSIGNED-PAYLOAD'].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${c.STORAGE_SECRET_KEY}`, day), c.STORAGE_REGION), 's3'), 'aws4_request');
  const signature = hmac(key, `AWS4-HMAC-SHA256\n${date}\n${scope}\n${hash(canonical)}`).toString('hex');
  return { url: `${url.origin}${path}?${canonicalQuery}&X-Amz-Signature=${signature}`, method: 'PUT', headers: { 'Content-Length': String(input.byteSize), 'Content-Type': input.contentType }, expires_at: input.expiresAt.toISOString() };
}
export async function headQuarantine(key: string): Promise<{ size: number; lastModified: Date; etag: string }> {
  validKey(key);
  try { const stat = await getClients().internal.statObject(getConfig().STORAGE_QUARANTINE_BUCKET, key); return { size: stat.size, lastModified: stat.lastModified, etag: stat.etag }; }
  catch { throw new AppError(503, 'dependency_unavailable'); }
}
const mime: Record<FileFormat, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip: 'application/zip' };
export async function signCleanGet(input: { key: string; originalName: string; format: FileFormat; disposition: DownloadDisposition; expiresAt: Date }): Promise<string> {
  validKey(input.key);
  if (input.disposition === 'inline' && !['pdf', 'jpg', 'png'].includes(input.format)) throw new AppError(422, 'validation_error');
  const c = getConfig();
  const seconds = ttl(input.expiresAt, 300);
  const name = input.originalName.replace(/[\r\n\x00-\x1f\x7f"\\/]/g, '_').slice(0, 180) || 'download';
  try { return await getClients().signing.presignedGetObject(c.STORAGE_CLEAN_BUCKET, input.key, seconds, { 'response-content-type': mime[input.format], 'response-content-disposition': `${input.disposition}; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encode(name)}` }); }
  catch { throw new AppError(503, 'dependency_unavailable'); }
}
export async function deleteObject(container: string, key: string): Promise<void> {
  validKey(key);
  const c = getConfig();
  if (![c.STORAGE_CLEAN_BUCKET, c.STORAGE_QUARANTINE_BUCKET, c.STORAGE_AVATAR_BUCKET].includes(container)) throw new AppError(403, 'forbidden');
  try { await getClients().internal.removeObject(container, key); }
  catch (e) { if ((e as { code?: string }).code !== 'NoSuchKey') throw new AppError(503, 'dependency_unavailable'); }
}
export async function probeStorage(): Promise<void> {
  const c = getConfig();
  if (!await getClients().internal.bucketExists(c.STORAGE_QUARANTINE_BUCKET) || !await getClients().internal.bucketExists(c.STORAGE_CLEAN_BUCKET)) throw new Error('Storage unavailable');
}

// The destination has no client PUT URL. Conditional copy pins the HEAD-validated bytes even
// if a previously started PUT finishes on the source after its signed request has expired.
export async function pinQuarantine(source: string, destination: string, etag: string): Promise<void> {
  validKey(source); validKey(destination);
  if(source===destination || !/^[a-f0-9]{32}(?:-[0-9]+)?$/i.test(etag))throw new AppError(422,'invalid_upload');
  const c=getConfig(),conditions=new CopyConditions();conditions.setMatchETag(etag);
  try { await getClients().internal.copyObject(c.STORAGE_QUARANTINE_BUCKET,destination,`/${c.STORAGE_QUARANTINE_BUCKET}/${source}`,conditions); }
  catch(e) { if((e as {code?:string}).code==='PreconditionFailed')throw new AppError(409,'upload_not_finalized');throw new AppError(503,'dependency_unavailable'); }
}

// Profile pictures. Keys are <profile id>/<uuid> in quarantine and in the private avatar bucket;
// the caller checks ownership. The API identity can write only the avatar bucket, never clean resources.
export type AvatarContentType = 'image/jpeg' | 'image/png' | 'image/webp';
const avatarExtension: Record<AvatarContentType, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const missing = (e: unknown) => ['NotFound', 'NoSuchKey'].includes((e as { code?: string }).code ?? '');
export async function statAvatarUpload(key: string): Promise<{ size: number; etag: string; contentType: string }> {
  validKey(key);
  try {
    const stat = await getClients().internal.statObject(getConfig().STORAGE_QUARANTINE_BUCKET, key);
    const meta = stat.metaData as Record<string, string> | undefined;
    return { size: stat.size, etag: stat.etag, contentType: String(meta?.['content-type'] ?? meta?.['Content-Type'] ?? '').toLowerCase() };
  } catch (e) {
    // A missing object is a stale or never-used upload key, not an outage.
    if (missing(e)) throw new AppError(422, 'invalid_upload');
    throw new AppError(503, 'dependency_unavailable');
  }
}
// Conditional copy pins the HEAD-validated bytes into the avatar bucket. That bucket has no
// client PUT URL, so the copy cannot change after the type check below reads it.
export async function promoteAvatar(source: string, destination: string, etag: string): Promise<void> {
  validKey(source); validKey(destination);
  if (!/^[a-f0-9]{32}(?:-[0-9]+)?$/i.test(etag)) throw new AppError(422, 'invalid_upload');
  const c = getConfig(), conditions = new CopyConditions(); conditions.setMatchETag(etag);
  try { await getClients().internal.copyObject(c.STORAGE_AVATAR_BUCKET, destination, `/${c.STORAGE_QUARANTINE_BUCKET}/${source}`, conditions); }
  catch (e) {
    if ((e as { code?: string }).code === 'PreconditionFailed') throw new AppError(409, 'upload_not_finalized');
    if (missing(e)) throw new AppError(422, 'invalid_upload');
    throw new AppError(503, 'dependency_unavailable');
  }
}
export async function readAvatarPrefix(key: string, length: number): Promise<Buffer> {
  validKey(key);
  if (!Number.isInteger(length) || length < 1 || length > 64) throw new AppError(422, 'validation_error');
  try {
    const stream = await getClients().internal.getPartialObject(getConfig().STORAGE_AVATAR_BUCKET, key, 0, length);
    const chunks: Buffer[] = []; let size = 0;
    for await (const chunk of stream) { const b = Buffer.from(chunk as Uint8Array); chunks.push(b); size += b.length; if (size >= length) break; }
    stream.destroy();
    return Buffer.concat(chunks).subarray(0, length);
  } catch { throw new AppError(503, 'dependency_unavailable'); }
}
export async function signAvatarGet(input: { key: string; contentType: AvatarContentType; expiresAt: Date }): Promise<string> {
  validKey(input.key);
  const ext = avatarExtension[input.contentType];
  if (!ext) throw new AppError(422, 'validation_error');
  const seconds = ttl(input.expiresAt, 300);
  try { return await getClients().signing.presignedGetObject(getConfig().STORAGE_AVATAR_BUCKET, input.key, seconds, { 'response-content-type': input.contentType, 'response-content-disposition': `inline; filename="avatar.${ext}"` }); }
  catch { throw new AppError(503, 'dependency_unavailable'); }
}
