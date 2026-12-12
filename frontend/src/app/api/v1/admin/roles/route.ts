import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations } from '@/lib/domain/admin';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const GET = apiRoute('listRoles', 'Admin', validation.listRolesSchema, operations.listRoles);
export const POST = apiRoute('createRole', 'Admin', validation.createRoleSchema, operations.createRole);
export function HEAD() { return methodNotAllowed(["GET", "POST"]); }
export function PUT() { return methodNotAllowed(["GET", "POST"]); }
export function PATCH() { return methodNotAllowed(["GET", "POST"]); }
export function DELETE() { return methodNotAllowed(["GET", "POST"]); }
export function OPTIONS() { return methodNotAllowed(["GET", "POST"]); }
