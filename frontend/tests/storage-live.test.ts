import { describe,it,expect,beforeAll,afterAll,vi } from 'vitest';
import { Client } from 'minio';
import { request } from 'node:http';
import { createUpload,headQuarantine,pinQuarantine,deleteObject,signCleanGet,statAvatarUpload,promoteAvatar,readAvatarPrefix,signAvatarGet } from '@/lib/minio';
import { detectAvatarType } from '@/lib/domain/profiles';
import { resetConfigForTest } from '@/lib/config';
import { env,id,otherId } from './helpers';
const nativeFetch=globalThis.fetch;
const localFetch:typeof fetch=(input,init)=>{const url=new URL(String(input));if(url.hostname!=='127.0.0.1')throw new Error('Loopback only');return nativeFetch(input,init);};
const enabled=process.env.LOCAL_STORAGE_INTEGRATION==='true';
describe.skipIf(!enabled)('disposable local MinIO immutability proof',()=>{
  let client:Client;
  beforeAll(async()=>{
    const url=new URL(process.env.API_TEST_STORAGE_URL??'');if(url.hostname!=='127.0.0.1'||url.protocol!=='http:')throw new Error('Disposable loopback MinIO required');
    const access=process.env.API_TEST_STORAGE_ACCESS!,secret=process.env.API_TEST_STORAGE_SECRET!;
    for(const[k,v]of Object.entries({...env,STORAGE_ENDPOINT:url.host,STORAGE_PUBLIC_ENDPOINT:url.origin,STORAGE_ACCESS_KEY:access,STORAGE_SECRET_KEY:secret}))vi.stubEnv(k,v);resetConfigForTest();
    client=new Client({endPoint:url.hostname,port:Number(url.port),useSSL:false,accessKey:access,secretKey:secret,region:'us-east-1'});
    await client.makeBucket('quarantine','us-east-1');await client.makeBucket('resources','us-east-1');await client.makeBucket('avatars','us-east-1');
  });
  afterAll(()=>{vi.unstubAllEnvs();resetConfigForTest();});
  async function bytes(bucket:string,key:string){const stream=await client.getObject(bucket,key);const chunks:Buffer[]=[];for await(const chunk of stream)chunks.push(Buffer.from(chunk));return Buffer.concat(chunks).toString();}
  it('binds PUT size/type, denies anonymous reads and late replay, and isolates an in-flight overwrite from pinned bytes',async()=>{
    const source=`${id}/${otherId}`,pinned=`${id}/${id}/${otherId}`,expires=new Date(Date.now()+4000);
    const upload=await createUpload({key:source,byteSize:16,contentType:'application/pdf',expiresAt:expires});
    const initial=await localFetch(upload.url,{method:'PUT',headers:upload.headers,body:'AAAAAAAAAAAAAAAA'});expect(initial.status).toBe(200);
    const wrongHeaders={...upload.headers,'Content-Type':'image/png'};
    expect((await localFetch(upload.url,{method:'PUT',headers:wrongHeaders,body:'AAAAAAAAAAAAAAAA'})).status).toBe(403);
    expect((await localFetch(`${process.env.API_TEST_STORAGE_URL}/quarantine/${source}`)).status).toBe(403);
    const pending=request(upload.url,{method:'PUT',headers:upload.headers});
    const completed=new Promise<number>((resolve,reject)=>{pending.on('response',response=>{response.resume();response.on('end',()=>resolve(response.statusCode!));});pending.on('error',reject);});
    pending.flushHeaders();pending.write('BBBB');
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,expires.getTime()-Date.now())+1100));
    const before=await headQuarantine(source);expect(before.size).toBe(16);expect(before.lastModified.getTime()).toBeLessThanOrEqual(expires.getTime());
    await pinQuarantine(source,pinned,before.etag);
    pending.end('BBBBBBBBBBBB');expect(await completed).toBe(200);
    expect(await bytes('quarantine',source)).toBe('BBBBBBBBBBBBBBBB');expect(await bytes('quarantine',pinned)).toBe('AAAAAAAAAAAAAAAA');
    expect((await localFetch(upload.url,{method:'PUT',headers:upload.headers,body:'CCCCCCCCCCCCCCCC'})).status).toBe(403);
    await expect(pinQuarantine(source,`${id}/${otherId}/${id}`,before.etag)).rejects.toMatchObject({status:409});
    // A separate clean promotion demonstrates clean-only signing and safe response headers.
    await client.copyObject('resources',pinned,`/quarantine/${pinned}`);
    const clean=await signCleanGet({key:pinned,originalName:'notes.pdf',format:'pdf',disposition:'inline',expiresAt:new Date(Date.now()+10000)});
    const downloaded=await localFetch(clean);expect(downloaded.status).toBe(200);expect(downloaded.headers.get('content-type')).toBe('application/pdf');expect(await downloaded.text()).toBe('AAAAAAAAAAAAAAAA');
    await deleteObject('quarantine',source);await deleteObject('quarantine',pinned);await deleteObject('resources',pinned);
  },15000);
  it('promotes a checked avatar into the private avatar bucket and serves it only through a short signed inline GET',async()=>{
    const png=Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),Buffer.alloc(56,1)]);
    const source=`${id}/${otherId}`,clean=`${id}/33333333-3333-4333-8333-333333333333`;
    const upload=await createUpload({key:source,byteSize:png.length,contentType:'image/png',expiresAt:new Date(Date.now()+60000)});
    expect((await localFetch(upload.url,{method:'PUT',headers:upload.headers,body:png})).status).toBe(200);
    const head=await statAvatarUpload(source);expect(head).toMatchObject({size:png.length,contentType:'image/png'});
    await expect(promoteAvatar(source,clean,'0'.repeat(32))).rejects.toMatchObject({status:409});
    await promoteAvatar(source,clean,head.etag);
    // A later PUT through the still-valid URL cannot change the promoted copy.
    const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'.padEnd(png.length,' '));
    expect((await localFetch(upload.url,{method:'PUT',headers:upload.headers,body:svg})).status).toBe(200);
    expect(detectAvatarType(await readAvatarPrefix(clean,16))).toBe('image/png');
    expect((await localFetch(`${process.env.API_TEST_STORAGE_URL}/avatars/${clean}`)).status).toBe(403);
    await expect(client.statObject('resources',clean)).rejects.toMatchObject({code:'NotFound'});
    expect(new URL(await signAvatarGet({key:clean,contentType:'image/png',expiresAt:new Date(Date.now()+1000)})).pathname).toBe(`/avatars/${clean}`);
    const url=await signAvatarGet({key:clean,contentType:'image/png',expiresAt:new Date(Date.now()+300000)});
    expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe('300');
    const served=await localFetch(url);expect(served.status).toBe(200);expect(served.headers.get('content-type')).toBe('image/png');
    expect(served.headers.get('content-disposition')).toBe('inline; filename="avatar.png"');expect(Buffer.from(await served.arrayBuffer()).equals(png)).toBe(true);
    await deleteObject('quarantine',source);await deleteObject('avatars',clean);
    await expect(statAvatarUpload(source)).rejects.toMatchObject({status:422});
    await expect(deleteObject('avatars',clean)).resolves.toBeUndefined();
  },15000);
});
