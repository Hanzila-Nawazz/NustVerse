import { describe,it,expect } from 'vitest';
import { readFileSync,readdirSync } from 'node:fs';
import path from 'node:path';
import { schemas, getMyProfileSchema, listCoursesSchema, reviewCatalogueRequestSchema, createSupportSchema } from '@/lib/validation';
import { endpoints } from '@/lib/endpoint-manifest';
import { getOpenApiDocument,getSwaggerHtml } from '@/lib/openapi';
import { id,ownProfile } from './helpers';
describe('phase contract parity', () => {
  it('implements the complete inventory of 137 approved operations with sibling contracts', () => {
    const source=readFileSync('../blueprint/ENDPOINTS.md','utf8');
    const rows=source.split('\n').filter(l => /^\| \w+ \| (GET|POST|PUT|PATCH|DELETE) \| \/api/.test(l));
    expect(rows).toHaveLength(137);
    expect(endpoints).toHaveLength(137);
    expect(Object.keys(schemas).sort()).toEqual(endpoints.map(e=>e.operationId).sort());
    for(const e of endpoints) {
      expect(source).toContain(`| ${e.operationId} | ${e.method} | ${e.path} | ${e.guard} |`);
      const file=`src/app${e.path.replace(/\{(\w+)\}/g,'[$1]')}/route.ts`;
      expect(readFileSync(file,'utf8')).toContain(`export const ${e.method} =`);
      expect(readFileSync(`${file}.md`,'utf8')).toContain(e.operationId);
    }
  });
  it('schema inventory matches immutable database names and enums', () => {
    const migrations=readdirSync('../supabase/migrations').filter(f=>f.endsWith('.sql'));
    expect(migrations.filter(f=>f.startsWith('20261125'))).toHaveLength(12);
    expect(migrations).toContain('20261129000100_backend_runtime_access.sql');
    const sql=migrations.map(f=>readFileSync(path.join('../supabase/migrations',f),'utf8')).join('\n');
    for(const name of ['profiles','programmes','catalogue_requests','support_requests','moderator_scopes']) expect(sql).toMatch(new RegExp(`public\\.${name}\\b`));
    for(const value of ['pending_moderator','pending_admin','approved','rejected','course','instructor','term','resource_type']) expect(sql).toContain(`'${value}'`);
    expect(sql).toContain('review_catalogue_request(');
  });
  it('documents exactly implemented operations, response schemas and bearer exceptions', () => {
    const doc=getOpenApiDocument();
    expect(doc.openapi).toBe('3.1.0');
    const ids=[];
    for(const e of endpoints) {
      const operation=doc.paths![e.path]![e.method.toLowerCase() as 'get']!;
      expect(operation.operationId).toBe(e.operationId);
      expect(operation.responses).toHaveProperty(String(e.status));
      expect(operation.responses!['405']).toHaveProperty('headers.Allow');
      expect(operation.responses!['429']).toHaveProperty('headers.Retry-After');
      expect(operation.security).toEqual(['Public','Hook','Internal'].includes(e.guard) ? [] : [{bearerAuth:[]}]);
      ids.push(operation.operationId);
    }
    expect(new Set(ids).size).toBe(endpoints.length);
    const json=JSON.stringify(doc);
    for(const match of json.matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)) expect(doc.components?.schemas).toHaveProperty(match[1]);
  });
  it('strict inputs prevent mass assignment, duplicate values and invalid approval', () => {
    expect(schemas.register.body.safeParse({email:'x@example.test',roles:['administrator']}).success).toBe(false);
    expect(schemas.verifyEmail.body.safeParse({type:'signup',token_hash:'synthetic',password:'abcdefgh'}).success).toBe(false);
    expect(listCoursesSchema.query.safeParse({page:'Infinity'}).success).toBe(false);
    expect(listCoursesSchema.query.safeParse({include_inactive:'false'}).data?.include_inactive).toBe(false);
    expect(reviewCatalogueRequestSchema.body.safeParse({decision:'approved',reason:'Approved'}).success).toBe(false);
    expect(reviewCatalogueRequestSchema.body.safeParse({decision:'approved',reason:'Approved',resolved_id:id}).success).toBe(true);
    expect(reviewCatalogueRequestSchema.body.safeParse({decision:'approved',new_entry:{name:'New instructor'}}).success).toBe(true);
    for (const body of [{decision:'approved',resolved_id:id,new_entry:{name:'Both'}},{decision:'rejected'},{decision:'rejected',reason:'No',new_entry:{name:'Extra'}},{decision:'approved',new_entry:{name:'X',is_active:true}}]) expect(reviewCatalogueRequestSchema.body.safeParse(body).success).toBe(false);
    expect(createSupportSchema.body.safeParse({category:'feedback',requested_year:2026,reason:'Feedback'}).success).toBe(false);
  });
  it('response projection strips private fields and rejects wrong types', () => {
    expect(getMyProfileSchema.responses[200].parse({...ownProfile,object_key:'private'})).not.toHaveProperty('object_key');
    expect(getMyProfileSchema.responses[200].safeParse({...ownProfile,is_suspended:'false'}).success).toBe(false);
  });
  it('bundles offline Swagger with CSP nonce and no validation fetch', async () => {
    const html=await getSwaggerHtml('synthetic_nonce_12345');
    expect(html).toContain('nonce="synthetic_nonce_12345"');
    expect(html).toContain("url:'/api/v1/openapi.json'");
    expect(html).toContain('validatorUrl:null');
    expect(html).not.toMatch(/<script[^>]+src="https?:/);
    await expect(getSwaggerHtml('"malicious')).rejects.toThrow('nonce');
  });
});
