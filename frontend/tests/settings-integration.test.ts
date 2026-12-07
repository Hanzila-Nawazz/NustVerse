import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { NextRequest } from 'next/server';
import { operations as admin } from '@/lib/domain/admin';
import { apiRoute } from '@/lib/http';
import { schemas } from '@/lib/validation';
import { resetConfigForTest } from '@/lib/config';
import { closePool, getPool, withTx } from '@/lib/db';
import { loadActor } from '@/lib/auth';
import { closeRedis, redisClient } from '@/lib/redis';
import { closeNats, getNats } from '@/lib/nats';
import { getSettings } from '@/lib/settings';
import { context, env, id, makeDeps } from './helpers';

const local = process.env.LOCAL_INTEGRATION === 'true';
const administrator = '33333333-3333-4333-8333-333333333333';
const reason = 'Synthetic configuration test';
const empty = {params:{},query:{},body:undefined};

describe.skipIf(!local)('settings on disposable PostgreSQL, Redis and NATS', () => {
  let owner: Pool;
  beforeAll(() => {
    const urls = {
      DATABASE_URL: process.env.API_TEST_DATABASE_URL,
      REDIS_URL: process.env.API_TEST_REDIS_URL,
      NATS_URL: process.env.API_TEST_NATS_URL,
    };
    for (const value of [process.env.API_OWNER_DATABASE_URL,...Object.values(urls)]) {
      const u = new URL(value ?? '');
      if (u.hostname !== '127.0.0.1' || u.protocol === 'postgresql:' && u.pathname !== '/nustverse_api_test') {
        throw new Error('Disposable loopback services required');
      }
    }
    owner = new Pool({connectionString:process.env.API_OWNER_DATABASE_URL,max:2});
    for (const [key,value] of Object.entries({...env,...urls})) vi.stubEnv(key,value);
    resetConfigForTest();
  });
  afterAll(async () => {
    await closeNats(); await closeRedis(); await closePool(); await owner?.end();
    vi.unstubAllEnvs(); resetConfigForTest();
  });
  async function depsFor(subject: string) {
    const deps = makeDeps(undefined, await loadActor(getPool(),subject));
    deps.db = getPool();
    deps.withTx = withTx;
    deps.settings = getSettings;
    return deps;
  }

  it('enforces Admin, validates typed bounds, and atomically audits and queues changes', async () => {
    const adminDeps = await depsFor(administrator), studentDeps = await depsFor(id);
    const list = apiRoute('listSettings','Admin',schemas.listSettings,admin.listSettings,adminDeps);
    const result = await list(new NextRequest('http://local/api/v1/admin/settings'),{params:Promise.resolve({})});
    expect(result.status).toBe(200);
    expect((await result.json()).items).toContainEqual(expect.objectContaining({
      key:'uploads.daily_limit', value_type:'integer', value:15, default_value:15, min_value:1, max_value:500,
    }));
    const patch = async (key: string, value: unknown, deps = adminDeps, changeReason = reason) => {
      const route = apiRoute('patchSetting','Admin',schemas.patchSetting,admin.patchSetting,deps);
      return route(new NextRequest(`http://local/api/v1/admin/settings/${key}`, {
        method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({value,reason:changeReason}),
      }), {params:Promise.resolve({key})});
    };
    expect((await patch('uploads.daily_limit',31,studentDeps)).status).toBe(403);
    expect((await patch('uploads.unknown',true)).status).toBe(404);
    for (const [key,value] of [
      ['uploads.daily_limit',0],['uploads.daily_limit',1.25],['uploads.daily_limit','15'],
      ['uploads.formats',['pdf','pdf']],['uploads.formats',['exe']],['uploads.formats',[]],
      ['moderation.auto_hide',1],['content_checks.text_threshold',1.01],['content_checks.action',['delete']],['checks.title_similarity',1.1],['notifications.digest_hour',24],
      ['notifications.digest_timezone','Unknown/Zone'],['notifications.rejected_subject','Unsafe\r\nheader'],
      ['notifications.rejected_body','Invalid {{token}}'],['notifications.rejected_body','Broken {{name}'],
    ]) {
      expect((await patch(key as string,value)).status,key as string).toBe(422);
    }
    const changed = await patch('uploads.daily_limit',31);
    expect(changed.status).toBe(200);
    const setting = await changed.json();
    expect(setting).toMatchObject({value:31,updated_by:administrator});
    expect((await getPool().query('SELECT daily_upload_limit FROM public.platform_settings')).rows[0].daily_upload_limit).toBe(31);
    expect((await patch('uploads.daily_limit',31,adminDeps,'x'.repeat(2000))).status).toBe(200);
    expect((await patch('uploads.daily_limit',31,adminDeps,'x'.repeat(2001))).status).toBe(422);
    const audit = await getPool().query('SELECT actor_id,reason,details FROM public.audit_log WHERE entity_id=$1',[setting.id]);
    expect(audit.rows).toEqual([{actor_id:administrator,reason,details:{setting_key:'uploads.daily_limit',previous_value:15,value:31}}]);
    expect((await getPool().query('SELECT topic,payload FROM public.event_outbox WHERE entity_id=$1',[setting.id])).rows)
      .toEqual([{topic:'settings.changed',payload:{key:'uploads.daily_limit'}}]);
    await patch('uploads.daily_limit',15);
    if (new URL(process.env.API_TEST_DATABASE_URL!).username === 'nustverse_api') {
      await expect(getPool().query("UPDATE public.app_settings SET value='40' WHERE key='uploads.daily_limit'")).rejects.toHaveProperty('code','42501');
    }
    await expect(getPool().query('SELECT app_private.patch_app_setting($1,$2,$3,$4)',[id,'uploads.daily_limit','1',reason]))
      .rejects.toHaveProperty('code','42501');
  });

  it('refreshes a populated Redis snapshot when NATS delivers a settings event', async () => {
    const nc = await getNats();
    const key = 'rate.student';
    const redis = await redisClient();
    const storageKey = '{nustverse:settings}:snapshot';
    expect((await getSettings())[key]).toBe(120);
    await nc.flush();
    expect(await redis.ttl(storageKey)).toBeGreaterThan(0);
    try {
      await owner.query('SELECT app_private.patch_app_setting($1,$2,$3,$4)',[administrator,key,'41',reason]);
      expect((await getSettings())[key]).toBe(120);
      nc.publish('nustverse.settings.changed');
      await vi.waitFor(async () => expect((await getSettings())[key]).toBe(41));
    } finally {
      await owner.query('SELECT app_private.patch_app_setting($1,$2,$3,$4)',[administrator,key,'120',reason]);
      nc.publish('nustverse.settings.changed');
      await vi.waitFor(async () => expect((await getSettings())[key]).toBe(120));
    }
  });

  it('applies a shorter signup verification lifetime using the private Auth token lookup', async () => {
    const token = randomUUID();
    await owner.query("INSERT INTO auth.users(id,email,confirmation_token,confirmation_sent_at) VALUES($1,$2,$3,now()-interval '5 minutes')",
      [randomUUID(),`${token}@example.test`,token]);
    const current = async () => (await getPool().query('SELECT app_private.signup_token_current($1) AS current',[token])).rows[0].current;
    expect(await current()).toBe(true);
    try {
      await owner.query('SELECT app_private.patch_app_setting($1,$2,$3,$4)',[administrator,'auth.verification_seconds','60',reason]);
      expect(await current()).toBe(false);
    } finally {
      await owner.query('SELECT app_private.patch_app_setting($1,$2,$3,$4)',[administrator,'auth.verification_seconds','86400',reason]);
    }
  });

  it('uses current search and moderation values inside database workflows', async () => {
    const tx = await owner.connect();
    const resource = randomUUID();
    const revision = randomUUID();
    const student = randomUUID(), reporter = randomUUID();
    const query = 'configurableexamplezz';
    const patch = (key: string, value: number | boolean) => tx.query(
      'SELECT app_private.patch_app_setting($1,$2,$3,$4)',[administrator,key,JSON.stringify(value),reason],
    );
    try {
      await tx.query('BEGIN');
      await tx.query(`INSERT INTO auth.users(id,email,email_confirmed_at)
        SELECT uid,uid || '@example.test',now() FROM unnest($1::uuid[]) AS u(uid)`,[[student,reporter]]);
      await tx.query(`INSERT INTO public.profiles(id,display_name,programme_id,admission_year)
        SELECT uid,'Synthetic settings learner',$2,2026 FROM unnest($1::uuid[]) AS u(uid)`,[[student,reporter],id]);
      await tx.query(`INSERT INTO public.resources(id,uploader_id,offering_id,resource_type_id,title)
        VALUES($1,$2,$3,$3,$4)`,[resource,student,id,query]);
      await tx.query(`INSERT INTO public.resource_revisions(id,resource_id,revision_number,content_kind,link_url,sharing_rights_confirmed_at)
        VALUES($1,$2,1,'link','https://example.test/synthetic',now())`,[revision,resource]);
      await tx.query('SELECT app_private.submit_resource($1,$2,$3,$4)',[student,resource,randomUUID(),revision]);
      await tx.query("UPDATE public.resource_revisions SET check_status='passed' WHERE id=$1",[revision]);
      await tx.query('SELECT app_private.queue_content_check($1)',[revision]);
      const {rows:[job]} = await tx.query('SELECT app_private.claim_content_check(NULL,$1) AS payload',[revision]);
      await tx.query("SELECT app_private.complete_content_check($1,1,'local',0.1,NULL)",[job.payload.id]);
      await tx.query("SELECT app_private.review_resource($1,$2,'published')",[administrator,resource]);
      const score = async () => (await tx.query('SELECT score FROM app_private.search_resources($1,$2) WHERE resource_id=$3',
        [query,student,resource])).rows[0]?.score;
      const original = await score();
      expect(original).toBeGreaterThan(0);
      await patch('search.title_weight',0);
      expect(await score()).toBeLessThan(original);
      await patch('search.suggestion_min_chars',20);
      expect((await tx.query('SELECT * FROM app_private.search_suggestions($1,$2)',['CS101',student])).rows).toEqual([]);
      await patch('moderation.report_threshold',1);
      await patch('moderation.auto_hide',false);
      await tx.query("INSERT INTO public.resource_reports(resource_id,user_id,reason) VALUES($1,$2,'other')",[resource,administrator]);
      expect((await tx.query('SELECT status FROM public.resources WHERE id=$1',[resource])).rows[0].status).toBe('published');
      await patch('moderation.auto_hide',true);
      await tx.query("INSERT INTO public.resource_reports(resource_id,user_id,reason) VALUES($1,$2,'other')",
        [resource,reporter]);
      expect((await tx.query('SELECT status FROM public.resources WHERE id=$1',[resource])).rows[0].status).toBe('hidden');
    } finally {
      await tx.query('ROLLBACK');
      tx.release();
    }
  });

  it('corrects term and offering references and keeps an audit trail', async () => {
    const ctx = context(await depsFor(administrator),await loadActor(getPool(),administrator));
    const term = await admin.createTerm(ctx,{...empty,body:{year:2035,season:'Fall',reason}});
    const term2 = await admin.updateTerm(ctx,{...empty,params:{id:term.id},body:{season:'Spring',reason}});
    expect(term2).toMatchObject({id:term.id,year:2035,season:'Spring'});
    const offering = await admin.createOffering(ctx,{...empty,body:{course_id:id,term_id:term.id,reason}});
    const output = await admin.updateOffering(ctx,{...empty,params:{id:offering.id},body:{instructor_id:id,reason}});
    expect(output).toMatchObject({id:offering.id,term_id:term.id,instructor_id:id});
    expect((await getPool().query("SELECT id FROM public.audit_log WHERE entity_id=ANY($1::uuid[]) AND action='updated'",[[term.id,offering.id]])).rowCount).toBe(2);
  });
});
