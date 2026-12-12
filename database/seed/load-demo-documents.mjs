import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

const directory = new URL('./demo-documents/', import.meta.url);
const loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);

function api(base, token) {
  return async (path, options = {}) => {
    const { method = 'GET', body } = options;
    for (let attempt = 0; ; attempt += 1) {
      const response = await fetch(base + path, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      });
      const result = await response.json().catch(() => null);
      if (response.ok) {
        if (response.status === 204 || result !== null) return result;
        throw new Error(`${method} ${path} returned no JSON`);
      }
      if (response.status === 429 && result?.error?.code !== 'upload_quota_exceeded' && attempt < 3) {
        const seconds = Number(response.headers.get('Retry-After')) || 60;
        await wait(Math.min(60, seconds) * 1000 + 250);
        continue;
      }
      const error = new Error(`${method} ${path} returned ${response.status} (${result?.error?.code ?? 'HTTP error'})`);
      error.code = result?.error?.code;
      throw error;
    }
  };
}

async function list(request, path, filters = {}, perPage = 100) {
  const items = [];
  for (let page = 1; page <= 500; page += 1) {
    const query = new URLSearchParams({ ...filters, page, per_page: perPage });
    const result = await request(`${path}?${query}`);
    items.push(...result.items);
    if (!result.pagination.has_more) return items;
  }
  throw new Error(`Pagination limit reached for ${path}`);
}

function one(items, match, label) {
  const found = items.filter(match);
  if (found.length !== 1) throw new Error(`Expected one ${label}, found ${found.length}`);
  return found[0];
}

const normalizeCode = (code) => code.replace(/[\s-]/g, '').toUpperCase();

async function prepare(request, manifest, existing) {
  const schools = await list(request, '/catalogue/schools');
  const terms = await list(request, '/catalogue/terms');
  const types = await list(request, '/catalogue/resource-types');
  const tags = await list(request, '/catalogue/tags');
  const jobs = [];
  const courses = new Map();
  for (const doc of manifest) {
    if (!/^[a-z0-9-]+\.pdf$/.test(doc.file)) throw new Error('Invalid manifest filename');
    const bytes = await readFile(new URL(doc.file, directory));
    if (bytes.length >= 150_000 || bytes.subarray(0, 5).toString() !== '%PDF-') {
      throw new Error(`Invalid or oversized PDF ${doc.file}`);
    }
    const school = one(schools, (s) => s.abbreviation === doc.school, `school ${doc.school}`);
    if (!courses.has(school.id)) {
      courses.set(school.id, await list(request, '/catalogue/courses', { school_id: school.id }));
    }
    const course = one(courses.get(school.id), (c) => normalizeCode(c.code) === normalizeCode(doc.course_code),
      `course ${doc.school} ${doc.course_code}`);
    const term = one(terms, (t) => `${t.season} ${t.year}` === doc.term, `term ${doc.term}`);
    const type = one(types, (t) => t.name === doc.resource_type, `type ${doc.resource_type}`);
    const offerings = await list(request, '/catalogue/offerings', { course_id: course.id, term_id: term.id });
    const offering = one(offerings, (o) => !o.instructor_id, `offering ${doc.school} ${doc.course_code} ${doc.term}`);
    const metadata = {
      title: doc.title,
      description: doc.description,
      tag_ids: doc.tags.map((name) => one(tags, (t) => t.name === name, `tag ${name}`).id),
    };
    const matches = existing.filter((r) => r.title === doc.title);
    if (matches.length > 1) throw new Error(`Multiple uploads already use the title ${doc.title}`);
    const resource = matches.length ? await request(`/resources/${matches[0].id}/manage`) : undefined;
    if (resource && (resource.offering_id !== offering.id || resource.description !== doc.description)) {
      throw new Error(`Existing resource does not match the manifest entry ${doc.file}`);
    }
    jobs.push({ doc, bytes, course, offering, type, metadata, resource });
  }
  return jobs;
}

async function stage(request, job, local) {
  const { doc, bytes, offering, type, metadata } = job;
  job.resource ??= await request('/resources/drafts', {
    method: 'POST',
    body: { ...metadata, offering_id: offering.id, resource_type_id: type.id },
  });
  if (job.resource.status !== 'draft') return;
  const path = `/resources/${job.resource.id}`;
  const revision = job.resource.revisions.at(-1) ?? await request(`${path}/revisions`, {
    method: 'POST', body: { content_kind: 'files', confirm_sharing_rights: true },
  });
  job.revisionPath = `${path}/revisions/${revision.id}`;
  job.revisionId = revision.id;
  if (revision.files.length > 1 || revision.files.some((f) => f.original_name !== doc.file || f.byte_size !== bytes.length)) {
    throw new Error(`Unexpected files in the existing draft for ${doc.file}`);
  }
  const previous = revision.files[0];
  if (previous?.upload_completed_at) return;
  if (previous) {
    await request(`${job.revisionPath}/files/${previous.id}`, { method: 'DELETE' });
  }
  job.target = await request(`${job.revisionPath}/upload-urls`, {
    method: 'POST',
    body: { slot: 1, original_name: doc.file, byte_size: bytes.length, content_type: 'application/pdf' },
  });
  const { url, method, headers } = job.target.upload;
  if (local && !loopback.has(new URL(url).hostname)) throw new Error('Local API returned a non-local upload URL');
  let response;
  try {
    response = await fetch(url, { method, headers, body: bytes, redirect: 'error', signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new Error(`Could not send the signed PUT for ${doc.file}`);
  }
  await response.body?.cancel();
  if (!response.ok) throw new Error(`Signed PUT returned ${response.status} for ${doc.file}`);
}

async function submit(request, job) {
  if (job.resource.status !== 'draft') return;
  const { id } = job.resource;
  const target = job.target;
  if (target) {
    await wait(Math.max(0, Date.parse(target.expires_at) + 2_000 - Date.now()));
    await request(`${job.revisionPath}/files/${target.file_id}/complete`, {
      method: 'POST', body: { session_id: target.session_id },
    });
  }
  await request(`/resources/${id}/metadata`, { method: 'PATCH', body: job.metadata });
  const result = await request(`/resources/${id}/submit`, {
    method: 'POST', body: { revision_id: job.revisionId, idempotency_key: randomUUID() },
  });
  job.resource = result.resource;
}

async function publish(uploader, moderator, job) {
  const { id } = job.resource;
  const deadline = Date.now() + 300_000;
  while (job.resource.status === 'processing' && Date.now() < deadline) {
    await wait(3_000);
    job.resource = await uploader(`/resources/${id}/manage`);
  }
  if (job.resource.status === 'pending_review') {
    const review = await moderator(`/moderation/resources/${id}`);
    if (!review.content_check || review.files.length !== 1 ||
        review.files.some((file) => file.check_status !== 'passed' || file.storage_state !== 'clean')) {
      throw new Error(`Review checks are incomplete for ${job.doc.file}`);
    }
    await moderator(`/moderation/resources/${id}/review`, {
      method: 'POST', body: { decision: 'published', reason: 'Original demo study material checked for publication.' },
    });
  } else if (job.resource.status !== 'published') {
    throw new Error(`${job.doc.file} is ${job.resource.status}`);
  }
  const detail = await uploader(`/resources/${id}`);
  const sha256 = createHash('sha256').update(job.bytes).digest('hex');
  if (detail.status !== 'published' || detail.files.length !== 1 || detail.files[0].sha256 !== sha256) {
    throw new Error(`Published file verification failed for ${job.doc.file}`);
  }
  const query = new URLSearchParams({ q: job.doc.title, course_id: job.course.id });
  const search = await uploader(`/search?${query}`);
  if (!search.items.some((item) => item.id === id)) throw new Error(`Search did not find ${job.doc.file}`);
  console.log(`Published and searchable: ${job.doc.file} ${id}`);
}

async function main() {
  const [address, ...selectedFiles] = process.argv.slice(2);
  const { UPLOADER_ACCESS_TOKEN, MODERATOR_ACCESS_TOKEN } = process.env;
  if (!address || !UPLOADER_ACCESS_TOKEN || !MODERATOR_ACCESS_TOKEN) {
    throw new Error('Usage: set UPLOADER_ACCESS_TOKEN and MODERATOR_ACCESS_TOKEN, then run node database/seed/load-demo-documents.mjs API_BASE_URL [file.pdf ...]');
  }
  const url = new URL(address);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Use an HTTP(S) API base URL without credentials, a query or a fragment');
  }
  const path = url.pathname.replace(/\/+$/, '') || '/api/v1';
  const base = url.origin + path;
  const uploader = api(base, UPLOADER_ACCESS_TOKEN);
  const moderator = api(base, MODERATOR_ACCESS_TOKEN);
  const manifest = JSON.parse(await readFile(new URL('manifest.json', directory), 'utf8'));
  const selected = selectedFiles.length ? selectedFiles.map((file) => one(manifest, (d) => d.file === file, file)) : manifest;
  if (new Set(selected.map((doc) => doc.title)).size !== selected.length) throw new Error('Each selected title must be unique');
  const existing = await list(uploader, '/me/resources');
  const jobs = await prepare(uploader, selected, existing);
  const { remaining_today: remaining } = await uploader('/me/upload-quota');
  const needed = jobs.filter(({ resource }) => !resource || resource.status === 'draft').length;
  if (needed > remaining) throw new Error(`Need ${needed} upload slots, with ${remaining} remaining today`);
  for (const job of jobs) await stage(uploader, job, loopback.has(url.hostname));
  for (const job of jobs) await submit(uploader, job);
  for (const job of jobs) await publish(uploader, moderator, job);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
