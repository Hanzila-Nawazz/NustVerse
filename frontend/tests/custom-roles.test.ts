import { describe,it,expect,vi } from 'vitest';
import { NextRequest } from 'next/server';
import { authorize,customRoleCheck,effectivePermissions,requestPermission,type Actor } from '@/lib/auth';
import { operations as profiles } from '@/lib/domain/profiles';
import { operations as catalogue } from '@/lib/domain/catalogue';
import { operations as admin,roleSlug,roleAuditId } from '@/lib/domain/admin';
import { apiRoute } from '@/lib/http';
import { schemas } from '@/lib/validation';
import type { RolePermission } from '@/lib/contracts';
import { actor,context,id,makeDeps,time } from './helpers';

const perm=(module: RolePermission['module'],can_view=true,can_edit=false,can_remove=false): RolePermission=>({module,can_view,can_edit,can_remove});
const custom=(...permissions: RolePermission[]): Actor=>({...actor,roles:['student','study-lead'],permissions});
const scope={programme_id:id,programme_name:'Testing',admission_year:2026,assigned_at:time};

describe('custom role request mapping',()=>{
  it.each([
    ['Admin','GET','/api/v1/admin/courses','catalogue','view'],
    ['Admin','POST','/api/v1/admin/campuses','catalogue','edit'],
    ['Admin','DELETE','/api/v1/admin/instructors/x/schools/y','catalogue','remove'],
    ['Admin','GET','/api/v1/admin/domains','catalogue','view'],
    ['Admin','PATCH','/api/v1/admin/terms/x','catalogue','edit'],
    ['Admin','GET','/api/v1/admin/no-result-queries','catalogue','view'],
    ['Admin','GET','/api/v1/admin/users','users','view'],
    ['Admin','PUT','/api/v1/admin/users/x/moderator-scopes','users','edit'],
    ['Admin','GET','/api/v1/admin/roles','users','view'],
    ['Admin','POST','/api/v1/admin/support-requests/x/review','users','edit'],
    ['Admin','PATCH','/api/v1/admin/settings/k','settings','edit'],
    ['Admin','GET','/api/v1/admin/audit-logs','settings','view'],
    ['Admin','GET','/api/v1/admin/stats','settings','view'],
    ['Admin','GET','/api/v1/admin/moderation/escalated','review','view'],
    ['Admin','DELETE','/api/v1/admin/resources/x','review','remove'],
    ['Reviewer','GET','/api/v1/moderation/queue','review','view'],
    ['Reviewer','POST','/api/v1/catalogue/requests/x/review','review','edit'],
    ['Reviewer','HEAD','/api/v1/moderation/queue','review','view'],
  ] as const)('%s %s %s -> %s %s',(guard,method,path,module,action)=>{
    expect(requestPermission(guard,method,path)).toEqual({module,action});
  });
  it('ignores student routes and leaves unknown admin paths unmapped',()=>{
    expect(requestPermission('Student','POST','/api/v1/resources')).toBeNull();
    expect(requestPermission('Admin','GET','/api/v1/admin/unknown')).toBeNull();
  });
});

describe('central custom role check',()=>{
  it('leaves system roles unchanged',()=>{
    const administrator={...actor,roles:['student','administrator'],permissions:[]};
    expect(()=>customRoleCheck(administrator,'Admin','DELETE','/api/v1/admin/roles/x')).not.toThrow();
    const moderator={...actor,roles:['student','moderator'],scopes:[scope]};
    expect(()=>customRoleCheck(moderator,'Reviewer','POST','/api/v1/moderation/resources/x/review')).not.toThrow();
    expect(()=>customRoleCheck(actor,'Student','POST','/api/v1/resources')).not.toThrow();
  });
  it('allows only the granted module and action',()=>{
    const curator=custom(perm('catalogue',true,true,false));
    expect(()=>customRoleCheck(curator,'Admin','GET','/api/v1/admin/domains')).not.toThrow();
    expect(()=>customRoleCheck(curator,'Admin','POST','/api/v1/admin/courses')).not.toThrow();
    expect(()=>customRoleCheck(curator,'Admin','DELETE','/api/v1/admin/courses/x/aliases/y')).toThrow(expect.objectContaining({status:403}));
    expect(()=>customRoleCheck(curator,'Admin','GET','/api/v1/admin/users')).toThrow(expect.objectContaining({status:403}));
    expect(()=>customRoleCheck(curator,'Admin','GET','/api/v1/admin/settings')).toThrow(expect.objectContaining({status:403}));
    expect(()=>customRoleCheck(curator,'Reviewer','GET','/api/v1/moderation/queue')).toThrow(expect.objectContaining({status:403}));
    expect(()=>customRoleCheck(curator,'Admin','GET','/api/v1/admin/unknown')).toThrow(expect.objectContaining({status:403}));
  });
  it('keeps role definitions and role grants with system administrators',()=>{
    const manager=custom(perm('users',true,true,true));
    expect(()=>customRoleCheck(manager,'Admin','GET','/api/v1/admin/roles')).not.toThrow();
    expect(()=>customRoleCheck(manager,'Admin','POST','/api/v1/admin/users/x/suspend')).not.toThrow();
    for(const [method,path] of [['POST','/api/v1/admin/roles'],['PATCH','/api/v1/admin/roles/study-lead'],['DELETE','/api/v1/admin/roles/study-lead'],['POST','/api/v1/admin/users/x/roles'],['DELETE','/api/v1/admin/users/x/roles/administrator']])
      expect(()=>customRoleCheck(manager,'Admin',method,path)).toThrow(expect.objectContaining({status:403}));
  });
  it('lets a custom review role through the Reviewer gate only with review access',async()=>{
    await expect(authorize(custom(perm('review')),'Reviewer')).resolves.toBeUndefined();
    await expect(authorize(custom(perm('review')),'Admin')).rejects.toMatchObject({status:403});
    await expect(authorize(custom(perm('browse',true,true,true)),'Reviewer')).rejects.toMatchObject({status:403});
    await expect(authorize(custom(perm('settings',false,false,false)),'Admin')).rejects.toMatchObject({status:403});
    await expect(authorize(custom(perm('settings')),'Admin')).resolves.toBeUndefined();
    const reviewer=custom(perm('review',true,false,false));
    expect(()=>customRoleCheck(reviewer,'Reviewer','GET','/api/v1/moderation/queue')).not.toThrow();
    expect(()=>customRoleCheck(reviewer,'Reviewer','POST','/api/v1/moderation/resources/x/review')).toThrow(expect.objectContaining({status:403}));
  });
  it('denies through apiRoute before the operation runs',async()=>{
    const deps=makeDeps();deps.authenticate=vi.fn(async()=>custom(perm('catalogue')));
    const operation=vi.fn(async()=>({items:[]}));
    const handler=apiRoute('adminUsers','Admin',schemas.adminUsers,operation,deps);
    const response=await handler(new NextRequest('http://localhost/api/v1/admin/users',{headers:{authorization:'Bearer synthetic'}}),{params:Promise.resolve({})});
    expect(response.status).toBe(403);expect(operation).not.toHaveBeenCalled();
  });
});

describe('browse and upload for custom roles',()=>{
  const alumni=custom(perm('browse',true,false,false));
  const check=(who: Actor,guard: 'Student'|'Owner'|'Verified',method: string,op: string)=>()=>customRoleCheck(who,guard,method,'/api/v1/x',op);
  it('maps student operations by module and action',()=>{
    expect(requestPermission('Student','POST','/api/v1/resources/x/files/y/download-url','downloadURL')).toEqual({module:'browse',action:'view'});
    expect(requestPermission('Student','PUT','/api/v1/resources/x/bookmark','addBookmark')).toEqual({module:'browse',action:'edit'});
    expect(requestPermission('Owner','DELETE','/api/v1/resources/x/draft','deleteDraft')).toEqual({module:'upload',action:'remove'});
    expect(requestPermission('Student','POST','/api/v1/catalogue/requests','createCatalogueRequest')).toEqual({module:'upload',action:'edit'});
    for(const op of ['getMyProfile','notifications','putPreferences','getDashboardStats','getMyPermissions','listCourses','upsertMyProfile'])expect(requestPermission('Student','GET','/api/v1/x',op)).toBeNull();
  });
  it('holds an Alumni role with browse view only to reading',()=>{
    expect(check(alumni,'Student','GET','search')).not.toThrow();
    expect(check(alumni,'Student','POST','downloadURL')).not.toThrow();
    expect(check(alumni,'Student','GET','getResource')).not.toThrow();
    expect(check(alumni,'Student','POST','createDraft')).toThrow(expect.objectContaining({status:403}));
    expect(check(alumni,'Owner','POST','submitResource')).toThrow(expect.objectContaining({status:403}));
    expect(check(alumni,'Student','GET','listMyResources')).toThrow(expect.objectContaining({status:403}));
    expect(check(alumni,'Student','PUT','addBookmark')).toThrow(expect.objectContaining({status:403}));
    expect(check(alumni,'Student','GET','notifications')).not.toThrow();
    expect(check(alumni,'Verified','PUT','upsertMyProfile')).not.toThrow();
    expect(check(custom(perm('browse',true,true,false)),'Student','PUT','addBookmark')).not.toThrow();
    expect(check(custom(perm('browse',true,true,false)),'Student','DELETE','removeBookmark')).toThrow(expect.objectContaining({status:403}));
  });
  it('merges custom roles with OR and keeps plain students and built-in staff open',()=>{
    const two={...custom(perm('browse')),roles:['student','alumni','uploader'],permissions:[perm('browse'),perm('upload',true,true,false)]};
    expect(check(two,'Student','POST','createDraft')).not.toThrow();
    expect(check(two,'Owner','DELETE','deleteDraft')).toThrow(expect.objectContaining({status:403}));
    expect(check(actor,'Student','PUT','addBookmark')).not.toThrow();
    const moderatorWithCustom={...custom(perm('catalogue')),roles:['student','moderator','study-lead']};
    expect(check(moderatorWithCustom,'Student','POST','createDraft')).not.toThrow();
  });
  it('reports effective permissions',async()=>{
    expect(effectivePermissions(actor).modules.upload).toEqual({view:true,edit:true,remove:true});
    expect(effectivePermissions(actor).modules.catalogue.view).toBe(false);
    const a=effectivePermissions(custom(perm('browse'),perm('catalogue',true,true,false)));
    expect(a).toMatchObject({is_admin:false,is_moderator:false,has_custom_role:true});
    expect(a.modules.browse).toEqual({view:true,edit:false,remove:false});
    expect(a.modules.upload.view).toBe(false);
    expect(a.modules.catalogue).toEqual({view:true,edit:true,remove:false});
    expect(effectivePermissions({...actor,roles:['student','administrator']}).modules.settings.remove).toBe(true);
    expect(effectivePermissions({...actor,roles:['student','moderator'],scopes:[scope]}).modules.review).toEqual({view:true,edit:true,remove:false});
    const who=custom(perm('settings'));
    const out=await profiles.getMyPermissions(context(makeDeps(()=>[],who),who));
    expect(out.modules.settings.view).toBe(true);
  });
  it('gives custom review roles the scoped catalogue queue',async()=>{
    const reviewer={...custom(perm('review',true,true,false)),scopes:[scope]};
    let values: unknown[]=[];
    const deps=makeDeps((q,v)=>{if(q.includes('pending_moderator'))values=v;return [];},reviewer);
    await catalogue.catalogueQueue(context(deps,reviewer),{params:{},query:{page:1,per_page:20},body:undefined});
    expect(values[2]).toBe(true);
  });
});

describe('role operations',()=>{
  const admins={...actor,roles:['student','administrator']};
  it('derives slugs and stable audit ids',()=>{
    expect(roleSlug('  Study Lead! ')).toBe('study-lead');
    expect(roleSlug('2nd year helpers')).toBe('role-2nd-year-helpers');
    expect(roleSlug('Café crew')).toBe('cafe-crew');
    expect(roleAuditId('study-lead')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(roleAuditId('study-lead')).toBe(roleAuditId('study-lead'));
  });
  it('validates role input',()=>{
    expect(schemas.grantRole.body.safeParse({role_code:'student',reason:'x'}).success).toBe(false);
    expect(schemas.grantRole.body.safeParse({role_code:'study-lead',reason:'x'}).success).toBe(true);
    expect(schemas.revokeRole.params.safeParse({id,role:'Bad Code'}).success).toBe(false);
    expect(schemas.createRole.body.safeParse({name:'A',permissions:[perm('users'),perm('users')],reason:'x'}).success).toBe(false);
    expect(schemas.createRole.body.safeParse({name:'A',permissions:[{module:'billing',can_view:true,can_edit:false,can_remove:false}],reason:'x'}).success).toBe(false);
    expect(schemas.updateRole.body.safeParse({reason:'x'}).success).toBe(false);
  });
  it('creates a role with permissions and an audit entry, and reports a taken code',async()=>{
    const sql: string[]=[];
    const deps=makeDeps((q)=>{sql.push(q);if(q.includes('INSERT INTO public.roles'))return [{}];if(q.includes('FROM public.roles r WHERE r.code'))return [{code:'study-lead',name:'Study lead',is_system:false,permissions:[],user_count:0}];return [];},admins);
    const out=await admin.createRole(context(deps,admins),{params:{},query:{},body:{name:'Study lead',permissions:[perm('catalogue')],reason:'Test'}});
    expect(out).toMatchObject({code:'study-lead'});
    expect(sql.some(q=>q.includes('INSERT INTO public.role_permissions'))).toBe(true);
    expect(sql.some(q=>q.includes('INSERT INTO public.audit_log'))).toBe(true);
    const taken=makeDeps(()=>[],admins);
    await expect(admin.createRole(context(taken,admins),{params:{},query:{},body:{name:'Study lead',permissions:[],reason:'Test'}})).rejects.toMatchObject({status:409,code:'conflict'});
  });
  it('locks system roles and refuses to delete a role in use',async()=>{
    const system=makeDeps(q=>q.includes('SELECT is_system')?[{is_system:true}]:[],admins);
    await expect(admin.updateRole(context(system,admins),{params:{code:'moderator'},query:{},body:{name:'Mods',reason:'Test'}})).rejects.toMatchObject({status:409,code:'role_locked'});
    await expect(admin.deleteRole(context(system,admins),{params:{code:'moderator'},query:{},body:{reason:'Test'}})).rejects.toMatchObject({status:409,code:'role_locked'});
    const used=makeDeps(q=>q.includes('SELECT is_system')?[{is_system:false}]:q.includes('LIMIT 1')?[{}]:[],admins);
    await expect(admin.deleteRole(context(used,admins),{params:{code:'study-lead'},query:{},body:{reason:'Test'}})).rejects.toMatchObject({status:409,code:'role_in_use'});
    const missing=makeDeps(()=>[],admins);
    await expect(admin.deleteRole(context(missing,admins),{params:{code:'nobody'},query:{},body:{reason:'Test'}})).rejects.toMatchObject({status:404});
  });
  it('invalidates holders after a permission change',async()=>{
    const deps=makeDeps(q=>q.includes('SELECT is_system')?[{is_system:false}]:q.includes('SELECT user_id FROM public.user_roles')?[{user_id:id}]:q.includes('FROM public.roles r WHERE r.code')?[{code:'study-lead',name:'Study lead',is_system:false,permissions:[],user_count:1}]:[],admins);
    await admin.updateRole(context(deps,admins),{params:{code:'study-lead'},query:{},body:{permissions:[perm('settings')],reason:'Test'}});
    expect(deps.invalidateActor).toHaveBeenCalledWith(id);
  });
});
