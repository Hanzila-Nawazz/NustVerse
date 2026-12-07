import { describe,it,expect,vi,beforeEach,afterEach } from 'vitest';
import { createHash,createHmac } from 'node:crypto';
import { createUpload,headQuarantine,signCleanGet,deleteObject,probeStorage,pinQuarantine } from '@/lib/minio';
import { resetConfigForTest } from '@/lib/config';
import { env,id,otherId,time } from './helpers';
const mock=vi.hoisted(()=>({construct:vi.fn(),stat:vi.fn(),presign:vi.fn(),remove:vi.fn(),exists:vi.fn(),copy:vi.fn()}));
vi.mock('minio',()=>({CopyConditions:class{matchETag='';setMatchETag(v:string){this.matchETag=v;}},Client:class{constructor(options:unknown){mock.construct(options);}statObject=mock.stat;presignedGetObject=mock.presign;removeObject=mock.remove;bucketExists=mock.exists;copyObject=mock.copy;}}));
beforeEach(()=>{for(const[k,v]of Object.entries(env))vi.stubEnv(k,v);resetConfigForTest();vi.useFakeTimers();vi.setSystemTime(new Date(time));mock.stat.mockResolvedValue({size:42,lastModified:new Date(time),etag:'a'.repeat(32)});mock.presign.mockResolvedValue('http://127.0.0.1:9000/unchanged-signed-url');mock.remove.mockResolvedValue(undefined);mock.exists.mockResolvedValue(true);});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();resetConfigForTest();vi.clearAllMocks();});
const key=`${id}/${otherId}`;
describe('private storage boundary',()=>{
  it('cryptographically binds exact length, MIME, public host and expiry in SigV4',async()=>{
    const signed=await createUpload({key,byteSize:42,contentType:'application/pdf',expiresAt:new Date(Date.now()+600000)});
    const url=new URL(signed.url);expect(url.origin).toBe(env.STORAGE_PUBLIC_ENDPOINT);expect(url.pathname).toBe(`/quarantine/${key}`);
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');expect(url.searchParams.get('X-Amz-Expires')).toBe('600');
    expect(signed.headers).toEqual({'Content-Length':'42','Content-Type':'application/pdf'});
    const expected=url.searchParams.get('X-Amz-Signature');url.searchParams.delete('X-Amz-Signature');
    const canonicalQuery=url.search.slice(1).replaceAll('+','%20');
    const hash=(s:string)=>createHash('sha256').update(s).digest('hex');const hmac=(k:string|Buffer,s:string)=>createHmac('sha256',k).update(s).digest();
    const scope='20261129/us-east-1/s3/aws4_request';
    const sign=(length:number)=>{
      const canonical=['PUT',url.pathname,canonicalQuery,`content-length:${length}\ncontent-type:application/pdf\nhost:${url.host}\n`,'content-length;content-type;host','UNSIGNED-PAYLOAD'].join('\n');
      const signingKey=hmac(hmac(hmac(hmac(`AWS4${env.STORAGE_SECRET_KEY}`,'20261129'),'us-east-1'),'s3'),'aws4_request');
      return hmac(signingKey,`AWS4-HMAC-SHA256\n20261129T000000Z\n${scope}\n${hash(canonical)}`).toString('hex');
    };
    expect(sign(42)).toBe(expected);expect(sign(43)).not.toBe(expected);
  });
  it.each([0,26214401,-1,NaN])('rejects invalid size %s',async byteSize=>{await expect(createUpload({key,byteSize,contentType:'application/pdf',expiresAt:new Date(Date.now()+600000)})).rejects.toMatchObject({status:422});});
  it('rejects unsafe keys, MIME and TTL boundaries',async()=>{
    await expect(createUpload({key:'../secret',byteSize:42,contentType:'application/pdf',expiresAt:new Date(Date.now()+600000)})).rejects.toMatchObject({status:422});
    await expect(createUpload({key,byteSize:42,contentType:'application/pdf\r\nX-Foo: bad',expiresAt:new Date(Date.now()+600000)})).rejects.toMatchObject({status:422});
    for(const delta of [0,601000])await expect(createUpload({key,byteSize:42,contentType:'application/pdf',expiresAt:new Date(Date.now()+delta)})).rejects.toMatchObject({status:422});
  });
  it('uses internal HEAD and clean-only downloads with safe filenames',async()=>{
    expect(await headQuarantine(key)).toEqual({size:42,lastModified:new Date(time),etag:'a'.repeat(32)});expect(mock.stat.mock.calls[0][0]).toBe('quarantine');
    const url=await signCleanGet({key,originalName:'unsafe"\r\nname.pdf',format:'pdf',disposition:'inline',expiresAt:new Date(Date.now()+300000)});
    expect(url).toBe('http://127.0.0.1:9000/unchanged-signed-url');expect(mock.presign.mock.calls[0][0]).toBe('resources');
    expect(mock.presign.mock.calls[0][3]['response-content-disposition']).not.toContain('\r');
    await expect(signCleanGet({key,originalName:'x.zip',format:'zip',disposition:'inline',expiresAt:new Date(Date.now()+300000)})).rejects.toMatchObject({status:422});
  });
  it('sanitizes store failures and makes missing deletes idempotent',async()=>{
    mock.stat.mockRejectedValue(new Error('secret'));await expect(headQuarantine(key)).rejects.toMatchObject({status:503});
    mock.presign.mockRejectedValue(new Error('secret'));await expect(signCleanGet({key,originalName:'x.pdf',format:'pdf',disposition:'attachment',expiresAt:new Date(Date.now()+1000)})).rejects.toMatchObject({status:503});
    await expect(deleteObject('public',key)).rejects.toMatchObject({status:403});
    mock.remove.mockRejectedValue({code:'NoSuchKey'});await expect(deleteObject('quarantine',key)).resolves.toBeUndefined();
    mock.remove.mockRejectedValue(new Error('secret'));await expect(deleteObject('resources',key)).rejects.toMatchObject({status:503});
  });
  it('pins a conditional private copy before later PUTs can replace checked bytes',async()=>{
    const destination=`${id}/${otherId}/${id}`;
    await pinQuarantine(key,destination,'a'.repeat(32));
    expect(mock.copy).toHaveBeenCalledWith('quarantine',destination,`/quarantine/${key}`,expect.objectContaining({matchETag:'a'.repeat(32)}));
    mock.copy.mockRejectedValueOnce({code:'PreconditionFailed'});
    await expect(pinQuarantine(key,destination,'a'.repeat(32))).rejects.toMatchObject({status:409});
    mock.copy.mockRejectedValueOnce(new Error('private'));await expect(pinQuarantine(key,destination,'a'.repeat(32))).rejects.toMatchObject({status:503});
    await expect(pinQuarantine(key,key,'bad')).rejects.toMatchObject({status:422});
  });
  it('checks both private buckets',async()=>{await probeStorage();expect(mock.exists).toHaveBeenCalledTimes(2);mock.exists.mockResolvedValue(false);await expect(probeStorage()).rejects.toThrow('Storage unavailable');});
});
