import { describe,it,expect,vi,beforeEach,afterEach } from 'vitest';
import { Readable } from 'node:stream';
import { statAvatarUpload,promoteAvatar,readAvatarPrefix,signAvatarGet,deleteObject } from '@/lib/minio';
import { resetConfigForTest,getConfig } from '@/lib/config';
import { env,id,otherId,time } from './helpers';
const mock=vi.hoisted(()=>({stat:vi.fn(),presign:vi.fn(),copy:vi.fn(),partial:vi.fn(),remove:vi.fn()}));
vi.mock('minio',()=>({CopyConditions:class{matchETag='';setMatchETag(v:string){this.matchETag=v;}},Client:class{statObject=mock.stat;presignedGetObject=mock.presign;copyObject=mock.copy;getPartialObject=mock.partial;removeObject=mock.remove;}}));
const key=`${id}/${otherId}`,destination=`${id}/33333333-3333-4333-8333-333333333333`;
beforeEach(()=>{for(const[k,v]of Object.entries(env))vi.stubEnv(k,v);resetConfigForTest();vi.useFakeTimers();vi.setSystemTime(new Date(time));});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();resetConfigForTest();vi.clearAllMocks();});
describe('avatar storage helpers',()=>{
  it('reads quarantine size, etag and stored type; a missing key is an invalid upload',async()=>{
    mock.stat.mockResolvedValue({size:10,etag:'a'.repeat(32),metaData:{'content-type':'Image/PNG'}});
    expect(await statAvatarUpload(key)).toEqual({size:10,etag:'a'.repeat(32),contentType:'image/png'});
    expect(mock.stat.mock.calls[0][0]).toBe('quarantine');
    mock.stat.mockRejectedValue({code:'NotFound'});await expect(statAvatarUpload(key)).rejects.toMatchObject({status:422,code:'invalid_upload'});
    mock.stat.mockRejectedValue(new Error('secret'));await expect(statAvatarUpload(key)).rejects.toMatchObject({status:503});
    await expect(statAvatarUpload('../etc')).rejects.toMatchObject({status:422});
  });
  it('copies quarantine bytes into the avatar bucket only when the etag still matches',async()=>{
    mock.copy.mockResolvedValue(undefined);
    await promoteAvatar(key,destination,'a'.repeat(32));
    const [bucket,object,source,conditions]=mock.copy.mock.calls[0];
    expect([bucket,object,source]).toEqual(['avatars',destination,`/quarantine/${key}`]);expect(conditions.matchETag).toBe('a'.repeat(32));
    mock.copy.mockRejectedValue({code:'PreconditionFailed'});await expect(promoteAvatar(key,destination,'a'.repeat(32))).rejects.toMatchObject({status:409});
    mock.copy.mockRejectedValue({code:'NoSuchKey'});await expect(promoteAvatar(key,destination,'a'.repeat(32))).rejects.toMatchObject({status:422});
    mock.copy.mockRejectedValue(new Error('secret'));await expect(promoteAvatar(key,destination,'a'.repeat(32))).rejects.toMatchObject({status:503});
    await expect(promoteAvatar(key,destination,'not-an-etag')).rejects.toMatchObject({status:422});
  });
  it('reads a bounded avatar prefix',async()=>{
    mock.partial.mockResolvedValue(Readable.from([Buffer.from('RIFF'),Buffer.from('....WEBPVP8 extra')]));
    const bytes=await readAvatarPrefix(destination,16);expect(bytes.length).toBe(16);expect(bytes.toString('latin1',8,12)).toBe('WEBP');
    expect(mock.partial.mock.calls[0].slice(0,4)).toEqual(['avatars',destination,0,16]);
    await expect(readAvatarPrefix(destination,65)).rejects.toMatchObject({status:422});
    mock.partial.mockRejectedValue(new Error('secret'));await expect(readAvatarPrefix(destination,16)).rejects.toMatchObject({status:503});
  });
  it('signs an avatar-bucket inline GET with the stored type and at most 300 seconds',async()=>{
    mock.presign.mockResolvedValue('http://127.0.0.1:9000/avatars/signed');
    expect(await signAvatarGet({key,contentType:'image/webp',expiresAt:new Date(Date.now()+300000)})).toBe('http://127.0.0.1:9000/avatars/signed');
    const [bucket,object,seconds,headers]=mock.presign.mock.calls[0];
    expect([bucket,object,seconds]).toEqual(['avatars',key,300]);
    expect(headers).toEqual({'response-content-type':'image/webp','response-content-disposition':'inline; filename="avatar.webp"'});
    await expect(signAvatarGet({key,contentType:'image/webp',expiresAt:new Date(Date.now()+301000)})).rejects.toMatchObject({status:422});
    await expect(signAvatarGet({key,contentType:'image/svg+xml' as 'image/png',expiresAt:new Date(Date.now()+1000)})).rejects.toMatchObject({status:422});
    mock.presign.mockRejectedValue(new Error('secret'));await expect(signAvatarGet({key,contentType:'image/png',expiresAt:new Date(Date.now()+1000)})).rejects.toMatchObject({status:503});
  });
  it('uses a separate private avatar bucket and refuses a shared bucket name',async()=>{
    expect(getConfig().STORAGE_AVATAR_BUCKET).toBe('avatars');
    mock.remove.mockResolvedValue(undefined);await deleteObject('avatars',key);expect(mock.remove).toHaveBeenCalledWith('avatars',key);
    for(const bucket of ['resources','quarantine']){vi.stubEnv('STORAGE_AVATAR_BUCKET',bucket);resetConfigForTest();expect(()=>getConfig()).toThrow();}
  });
});
