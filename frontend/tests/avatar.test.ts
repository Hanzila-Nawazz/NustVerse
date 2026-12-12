import { describe,it,expect,vi,beforeEach } from 'vitest';
import { schemas } from '@/lib/validation';
import { id,otherId,makeDeps,context,actor } from './helpers';
import type { QueryHandler } from './helpers';
const storage=vi.hoisted(()=>({createUpload:vi.fn(),statAvatarUpload:vi.fn(),promoteAvatar:vi.fn(),readCleanPrefix:vi.fn(),signAvatarGet:vi.fn(),deleteObject:vi.fn()}));
vi.mock('@/lib/minio',()=>storage);
import { operations,detectAvatarType,assertOwnAvatarKey,withAvatarURL,AVATAR_MAX_BYTES } from '@/lib/domain/profiles';

const third='33333333-3333-4333-8333-333333333333';
const ownKey=`${id}/${otherId}`;
const png=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,13,0x49,0x48,0x44,0x52]);
const jpeg=Buffer.from([0xff,0xd8,0xff,0xe0,0,0x10,0x4a,0x46,0x49,0x46,0,1,1,0,0,1]);
const webp=Buffer.concat([Buffer.from('RIFF'),Buffer.from([0x24,0,0,0]),Buffer.from('WEBPVP8 ')]);
const profileRow={id,email:'student@example.test',display_name:'Student',show_section:false,show_residence:false,batch_self_changes:0};
type State={profile:boolean;avatar:string|null;type?:string|null;fail?:boolean};
function db(state: State): {handler:QueryHandler;sql:string[]} {
  const sql:string[]=[];
  return {sql,handler:(text,values)=>{
    sql.push(text);
    if(text.startsWith('SELECT 1 FROM public.profiles'))return state.profile?[{'?column?':1}]:[];
    if(text.startsWith('SELECT avatar_object_key'))return state.profile?[{avatar_object_key:state.avatar}]:[];
    if(text.startsWith('UPDATE public.profiles SET avatar_object_key=$2')){if(state.fail)throw new Error('db down');state.avatar=values[1] as string;state.type=values[2] as string;return [];}
    if(text.startsWith('UPDATE public.profiles SET avatar_object_key=NULL')){state.avatar=null;state.type=null;return [];}
    if(text.includes('app_private.auth_user'))return [{...profileRow,avatar_object_key:state.avatar,avatar_content_type:state.type??null}];
    return [];
  }};
}
beforeEach(()=>{
  vi.clearAllMocks();
  storage.createUpload.mockImplementation(async(i:{key:string;byteSize:number;contentType:string;expiresAt:Date})=>({url:`http://127.0.0.1:9000/quarantine/${i.key}`,method:'PUT',headers:{'Content-Length':String(i.byteSize),'Content-Type':i.contentType},expires_at:i.expiresAt.toISOString()}));
  storage.statAvatarUpload.mockResolvedValue({size:1024,etag:'a'.repeat(32),contentType:'image/png'});
  storage.promoteAvatar.mockResolvedValue(undefined);
  storage.readCleanPrefix.mockResolvedValue(png);
  storage.signAvatarGet.mockImplementation(async(i:{key:string})=>`http://127.0.0.1:9000/resources/${i.key}?signed`);
  storage.deleteObject.mockResolvedValue(undefined);
});

describe('avatar input validation',()=>{
  const upload=schemas.createAvatarUploadURL.body,set=schemas.setAvatar.body;
  it.each(['image/jpeg','image/png','image/webp'])('accepts %s within 2 MB',type=>{expect(upload.safeParse({content_type:type,byte_size:AVATAR_MAX_BYTES}).success).toBe(true);});
  it.each([
    {content_type:'image/svg+xml',byte_size:10},{content_type:'image/gif',byte_size:10},{content_type:'application/pdf',byte_size:10},
    {content_type:'image/png',byte_size:AVATAR_MAX_BYTES+1},{content_type:'image/png',byte_size:0},{content_type:'image/png',byte_size:1.5},
    {content_type:'image/png'},{content_type:'image/png',byte_size:10,key:'x'},
  ])('rejects %j',value=>{expect(upload.safeParse(value).success).toBe(false);});
  it('accepts only a <uuid>/<uuid> upload key',()=>{
    expect(set.safeParse({upload_key:ownKey}).success).toBe(true);
    for(const upload_key of ['../x',`${id}/${otherId}/${third}`,`${id}`,`AAAAAAAA-1111-4111-8111-111111111111/${otherId}`,''])expect(set.safeParse({upload_key}).success).toBe(false);
    expect(set.safeParse({upload_key:ownKey,avatar_object_key:ownKey}).success).toBe(false);
  });
});

describe('avatar checks',()=>{
  it('detects JPEG, PNG and WebP magic bytes',()=>{
    expect(detectAvatarType(jpeg)).toBe('image/jpeg');expect(detectAvatarType(png)).toBe('image/png');expect(detectAvatarType(webp)).toBe('image/webp');
  });
  it.each([
    ['svg',Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">')],['xml svg',Buffer.from('<?xml version="1.0"?><svg')],
    ['text',Buffer.from('hello world, plain')],['pdf',Buffer.from('%PDF-1.7\n%âãÏÓ')],['gif',Buffer.from('GIF89a..........')],
    ['riff wave',Buffer.concat([Buffer.from('RIFF'),Buffer.alloc(4),Buffer.from('WAVEfmt ')])],['truncated png',png.subarray(0,7)],['empty',Buffer.alloc(0)],
  ])('rejects %s',(_name,bytes)=>{expect(detectAvatarType(bytes)).toBeNull();});
  it('accepts only keys issued under the caller id',()=>{
    expect(()=>assertOwnAvatarKey(ownKey,id)).not.toThrow();
    for(const key of [`${otherId}/${id}`,`${id}/${otherId}/${third}`,`${id}`,`${id}/`])expect(()=>assertOwnAvatarKey(key,id)).toThrow(expect.objectContaining({status:403}));
  });
  it('returns null without an avatar and a short signed inline URL with one',async()=>{
    const ctx=context();
    expect(await withAvatarURL(ctx,{id})).toEqual({id,avatar_url:null});
    expect(await withAvatarURL(ctx,{id,avatar_object_key:ownKey,avatar_content_type:'image/gif'})).toEqual({id,avatar_url:null});
    const signed=await withAvatarURL(ctx,{id,avatar_object_key:ownKey,avatar_content_type:'image/webp'});
    expect(signed).toEqual({id,avatar_url:`http://127.0.0.1:9000/resources/${ownKey}?signed`});
    expect(signed).not.toHaveProperty('avatar_object_key');
    const call=storage.signAvatarGet.mock.calls[0][0];expect(call.contentType).toBe('image/webp');
    expect(call.expiresAt.getTime()-Date.now()).toBeLessThanOrEqual(300000);
    storage.signAvatarGet.mockRejectedValueOnce(new Error('signing'));
    expect(await withAvatarURL(ctx,{id,avatar_object_key:ownKey,avatar_content_type:'image/png'})).toEqual({id,avatar_url:null});
  });
});

describe('avatar operations',()=>{
  it('signs a bound quarantine PUT under the caller id and requires a profile',async()=>{
    const state={profile:true,avatar:null};const {handler}=db(state);
    const out=await operations.createAvatarUploadURL(context(makeDeps(handler)),{params:{},query:{},body:{content_type:'image/png',byte_size:1024}});
    expect(out.upload_key).toMatch(new RegExp(`^${id}/[0-9a-f-]{36}$`));expect(out.upload.headers).toEqual({'Content-Length':'1024','Content-Type':'image/png'});
    const call=storage.createUpload.mock.calls[0][0];expect(call.key).toBe(out.upload_key);expect(call.expiresAt.getTime()-Date.now()).toBeLessThanOrEqual(600000);
    expect(schemas.createAvatarUploadURL.responses[201].safeParse(out).success).toBe(true);
    state.profile=false;
    await expect(operations.createAvatarUploadURL(context(makeDeps(db(state).handler)),{params:{},query:{},body:{content_type:'image/png',byte_size:1024}})).rejects.toMatchObject({status:403,code:'profile_incomplete'});
  });
  it('promotes a verified upload, records it, and deletes the source and previous avatar',async()=>{
    const old=`${id}/${third}`,state:State={profile:true,avatar:old,type:'image/jpeg'};const {handler,sql}=db(state);
    const out=await operations.setAvatar(context(makeDeps(handler)),{params:{},query:{},body:{upload_key:ownKey}});
    const [source,destination,etag]=storage.promoteAvatar.mock.calls[0];
    expect(source).toBe(ownKey);expect(destination).toMatch(new RegExp(`^${id}/`));expect(destination).not.toBe(ownKey);expect(etag).toBe('a'.repeat(32));
    expect(storage.readCleanPrefix).toHaveBeenCalledWith(destination,16);
    expect(state).toMatchObject({avatar:destination,type:'image/png'});
    expect(sql.some(s=>s.includes('pg_advisory_xact_lock'))).toBe(true);
    expect(storage.deleteObject.mock.calls).toEqual([['quarantine',ownKey],['resources',old]]);
    expect(out.avatar_url).toBe(`http://127.0.0.1:9000/resources/${destination}?signed`);
    expect(schemas.setAvatar.responses[200].safeParse(out).success).toBe(true);
    expect(out).not.toHaveProperty('avatar_object_key');
  });
  it('rejects another account key before touching storage',async()=>{
    await expect(operations.setAvatar(context(makeDeps(db({profile:true,avatar:null}).handler)),{params:{},query:{},body:{upload_key:`${otherId}/${id}`}})).rejects.toMatchObject({status:403,code:'forbidden'});
    expect(storage.statAvatarUpload).not.toHaveBeenCalled();
  });
  it('requires a profile before storage work',async()=>{
    await expect(operations.setAvatar(context(makeDeps(db({profile:false,avatar:null}).handler)),{params:{},query:{},body:{upload_key:ownKey}})).rejects.toMatchObject({status:403,code:'profile_incomplete'});
    expect(storage.statAvatarUpload).not.toHaveBeenCalled();
  });
  it.each([
    ['oversized',{size:AVATAR_MAX_BYTES+1,etag:'a'.repeat(32),contentType:'image/png'}],
    ['empty',{size:0,etag:'a'.repeat(32),contentType:'image/png'}],
    ['svg declared',{size:100,etag:'a'.repeat(32),contentType:'image/svg+xml'}],
  ])('rejects %s uploads without copying',async(_n,head)=>{
    storage.statAvatarUpload.mockResolvedValue(head);
    await expect(operations.setAvatar(context(makeDeps(db({profile:true,avatar:null}).handler)),{params:{},query:{},body:{upload_key:ownKey}})).rejects.toMatchObject({status:422,code:'invalid_upload'});
    expect(storage.promoteAvatar).not.toHaveBeenCalled();
  });
  it.each([
    ['svg bytes',Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">')],['pdf bytes',Buffer.from('%PDF-1.7 synthetic')],['jpeg declared as png',jpeg],
  ])('deletes the clean copy when %s fail the magic-byte check',async(_n,bytes)=>{
    storage.readCleanPrefix.mockResolvedValue(bytes);const state={profile:true,avatar:null};
    await expect(operations.setAvatar(context(makeDeps(db(state).handler)),{params:{},query:{},body:{upload_key:ownKey}})).rejects.toMatchObject({status:422,code:'invalid_upload'});
    const destination=storage.promoteAvatar.mock.calls[0][1];
    expect(storage.deleteObject.mock.calls).toEqual([['resources',destination]]);expect(state.avatar).toBeNull();
  });
  it('removes the clean copy if the database write fails',async()=>{
    const state:State={profile:true,avatar:null,fail:true};
    await expect(operations.setAvatar(context(makeDeps(db(state).handler)),{params:{},query:{},body:{upload_key:ownKey}})).rejects.toThrow('db down');
    expect(storage.deleteObject.mock.calls).toEqual([['resources',storage.promoteAvatar.mock.calls[0][1]]]);
  });
  it('propagates a changed upload as a conflict',async()=>{
    storage.promoteAvatar.mockRejectedValue(Object.assign(new Error('x'),{status:409,code:'upload_not_finalized'}));
    await expect(operations.setAvatar(context(makeDeps(db({profile:true,avatar:null}).handler)),{params:{},query:{},body:{upload_key:ownKey}})).rejects.toMatchObject({status:409});
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });
  it('keeps the new avatar when best-effort cleanup fails',async()=>{
    storage.deleteObject.mockRejectedValue(new Error('storage'));const state:State={profile:true,avatar:`${id}/${third}`,type:'image/png'};
    const out=await operations.setAvatar(context(makeDeps(db(state).handler)),{params:{},query:{},body:{upload_key:ownKey}});
    expect(out.avatar_url).toContain(state.avatar!);
  });
  it('removes idempotently',async()=>{
    const key=`${id}/${third}`,state:State={profile:true,avatar:key,type:'image/png'};const {handler,sql}=db(state);const deps=makeDeps(handler);
    const first=await operations.removeAvatar(context(deps));
    expect(first.avatar_url).toBeNull();expect(state.avatar).toBeNull();expect(storage.deleteObject.mock.calls).toEqual([['resources',key]]);
    const second=await operations.removeAvatar(context(deps));
    expect(second.avatar_url).toBeNull();expect(storage.deleteObject).toHaveBeenCalledTimes(1);
    expect(sql.filter(s=>s.startsWith('UPDATE public.profiles')).length).toBe(1);
    expect(schemas.removeAvatar.responses[200].safeParse(second).success).toBe(true);
    const none=await operations.removeAvatar(context(makeDeps(db({profile:false,avatar:null}).handler)));
    expect(none.avatar_url).toBeNull();
  });
  it('includes avatar_url in own and public profiles',async()=>{
    const key=`${id}/${third}`;
    const mine=await operations.getMyProfile(context(makeDeps(db({profile:true,avatar:key,type:'image/jpeg'}).handler)));
    expect(mine.avatar_url).toContain(key);
    const empty=await operations.getMyProfile(context(makeDeps(db({profile:true,avatar:null}).handler)));
    expect(empty.avatar_url).toBeNull();expect(schemas.getMyProfile.responses[200].safeParse(empty).success).toBe(true);
    const deps=makeDeps((text)=>text.includes('profile_directory')?[{id:otherId,display_name:'Other',published_resource_count:0,helpful_vote_total:0,avatar_object_key:`${otherId}/${third}`,avatar_content_type:'image/png'}]:[]);
    const other=await operations.getPublicProfile(context(deps,actor),{params:{id:otherId},query:{},body:undefined});
    expect(other.avatar_url).toContain(`${otherId}/${third}`);expect(schemas.getPublicProfile.responses[200].safeParse(other).success).toBe(true);
  });
});
