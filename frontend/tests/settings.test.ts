import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { apiRoute } from '@/lib/http';
import { settingDefaults } from '@/lib/settings';
import { schemas } from '@/lib/validation';
import { operations as auth } from '@/lib/domain/auth';
import { operations as resources } from '@/lib/domain/resources';
import { actor, context, id, makeDeps } from './helpers';

const route = { params: Promise.resolve({}) };

describe('configurable request policies', () => {
  it('applies role-specific limits and clamps implicit pagination without clamping explicit requests', async () => {
    const deps = makeDeps(undefined, {...actor, roles: ['student','moderator','administrator']});
    deps.settings = async () => ({
      ...settingDefaults, 'rate.administrator': 34, 'pagination.default': 12,
      'pagination.max_size': 8, 'pagination.max_page': 3,
    });
    const handler = apiRoute('listTerms','Student',schemas.listTerms,async (_ctx,{query}) => ({
      items: [], pagination: { page: query.page, per_page: query.per_page, has_more: false },
    }), deps);
    const result = await handler(new NextRequest('http://local/api/v1/catalogue/terms'), route);
    expect((await result.json()).pagination.per_page).toBe(8);
    expect(deps.rateLimit).toHaveBeenCalledWith(`administrator:${id}`,34,60);
    for (const query of ['per_page=9','page=4']) {
      expect((await handler(new NextRequest(`http://local/api/v1/catalogue/terms?${query}`), route)).status).toBe(400);
    }
  });

  it('checks token lifetime before forwarding verification', async () => {
    const deps = makeDeps(() => [{current:false}]);
    deps.settings = async () => settingDefaults;
    const input = {params:{},query:{},body:{type:'signup' as const,token_hash:'synthetic-hash',password:'synthetic1'}};
    await expect(auth.verifyEmail(context(deps),input)).rejects.toMatchObject({status:401});
    expect(deps.auth.verifyEmail).not.toHaveBeenCalled();
  });

  it('rejects disallowed format, slot and size before requesting an upload signature', async () => {
    const deps = makeDeps(sql => sql.includes('SELECT v.id,v.content_kind') ? [{id,content_kind:'files'}] : [{id}]);
    const ctx = {...context(deps),settings:{...settingDefaults,'uploads.max_bytes':42,'uploads.max_files':2,'uploads.formats':['pdf']}};
    for (const body of [
      {slot:1,original_name:'notes.pdf',byte_size:43},
      {slot:3,original_name:'notes.pdf',byte_size:42},
      {slot:1,original_name:'notes.png',byte_size:42},
    ]) {
      await expect(resources.uploadURL(ctx,{params:{id,revisionId:id},query:{},body})).rejects.toMatchObject({status:422});
    }
  });

  it('only accepts JSON values and a reason for registered-key patches', () => {
    for (const body of [{value:null,reason:'Test'},{value:15},{value:15,reason:'Test',max_value:500}]) {
      expect(schemas.patchSetting.body.safeParse(body).success).toBe(false);
    }
    expect(schemas.patchSetting.params.safeParse({key:'uploads.daily_limit'}).success).toBe(true);
    expect(schemas.patchSetting.params.safeParse({key:'../../jwt'}).success).toBe(false);
  });
});
