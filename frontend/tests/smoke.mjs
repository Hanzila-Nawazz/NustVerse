// Offline standalone acceptance. No service credentials are passed to the child.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import assert from 'node:assert/strict';
const directory = fileURLToPath(new URL('../.next/standalone/', import.meta.url));
const listener = createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');
const port = listener.address().port;await new Promise(resolve=>listener.close(resolve));
const child = spawn(process.execPath,['server.js'],{cwd:directory,env:{PATH:process.env.PATH,NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',HOSTNAME:'127.0.0.1',PORT:String(port)},stdio:['ignore','pipe','pipe']});
let logs='';child.stdout.on('data',d=>{logs+=d;});child.stderr.on('data',d=>{logs+=d;});
const origin=`http://127.0.0.1:${port}`;
try {
  let ready=false;
  for(let attempt=0;attempt<100;attempt++){
    if(child.exitCode!==null)throw new Error(`Standalone exited: ${logs.slice(-2000)}`);
    try{const r=await fetch(`${origin}/api/v1/healthz`);if(r.ok){ready=true;break;}}catch{}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert(ready,`Standalone health did not become ready: ${logs.slice(-4000)}`);
  const spec=await fetch(`${origin}/api/v1/openapi.json`,{headers:{'Accept-Encoding':'gzip'}});
  assert.equal(spec.status,200);assert.equal(spec.headers.get('content-encoding'),'gzip');
  const plainSpec=await fetch(`${origin}/api/v1/openapi.json`,{headers:{'Accept-Encoding':'gzip;q=0,identity;q=1'}});assert.equal(plainSpec.headers.get('content-encoding'),null);assert.equal(plainSpec.status,200);
  const doc=await spec.json();assert.equal(doc.openapi,'3.1.0');
  assert.equal(Object.values(doc.paths).flatMap(p=>Object.values(p)).length,114);
  const profile=doc.paths['/api/v1/me/profile'].get.responses['200'].content['application/json'].schema;
  assert('locked_school_id' in profile.properties);assert('approved_school_ids' in profile.properties);
  const publicProfile=doc.paths['/api/v1/users/{id}'].get.responses['200'].content['application/json'].schema;
  assert(!('locked_school_id' in publicProfile.properties));assert(!('approved_school_ids' in publicProfile.properties));
  const support=doc.paths['/api/v1/me/support-requests'].post;
  assert.equal(support.requestBody.content['application/json'].examples.school_change.value.category,'school_change');
  assert.match(support.description,/409 conflict/);
  assert.match(doc.paths['/api/v1/admin/support-requests/{id}/review'].post.description,/409 school_change_domain_changed/);
  const settings=doc.paths['/api/v1/admin/settings/{key}'].patch;
  assert.deepEqual(settings.requestBody.content['application/json'].examples.hold_action.value.value,['hold']);
  assert.equal(settings.responses['200'].content['application/json'].examples.synthetic.value.key,'uploads.daily_limit');
  for(const path of ['/api/v1/moderation/queue','/api/v1/admin/moderation/escalated']){
    const sample=doc.paths[path].get.responses['200'].content['application/json'].examples.synthetic.value.items[0];
    assert.equal(sample.status,'pending_review');
    assert.equal(sample.content_check.action,'hold');
  }
  const alias=await fetch(`${origin}/api/docs`);assert.equal(alias.status,200);assert.match(alias.headers.get('content-type'),/text\/html/);assert.match(alias.headers.get('content-security-policy'),/nonce-/);const aliasHtml=await alias.text();assert.match(aliasHtml,/SwaggerUIBundle/);assert(aliasHtml.includes("url:'/api/v1/openapi.json'"));assert(aliasHtml.includes('validatorUrl:null'));assert(aliasHtml.includes('persistAuthorization:false'));
  const deniedAlias=await fetch(`${origin}/api/docs`,{method:'POST'});assert.equal(deniedAlias.status,405);
  const docs=await fetch(`${origin}/api/v1/docs`);assert.equal(docs.status,200);
  assert.match(docs.headers.get('content-security-policy'),/nonce-/);assert.match(await docs.text(),/SwaggerUIBundle/);
  for(const [path,method,status] of [['/api/v1/unknown','GET',404],['/api/v1/healthz','HEAD',405],['/api/v1/healthz','DELETE',405],['/api/v1/readyz','GET',404]]){
    const response=await fetch(origin+path,{method});assert.equal(response.status,status,`${method} ${path}`);
  }
  process.stdout.write('Standalone health, all 114 OpenAPI operations, school lock, settings and review examples, local Swagger assets, gzip, 404/405 and private-route denial passed.\n');
} finally {
  child.kill('SIGTERM');
  await Promise.race([once(child,'exit'),new Promise(resolve=>{const timer=setTimeout(()=>{child.kill('SIGKILL');resolve();},3000);timer.unref();})]);
}
