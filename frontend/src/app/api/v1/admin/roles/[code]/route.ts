import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations } from '@/lib/domain/admin';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const PATCH = apiRoute('updateRole', 'Admin', validation.updateRoleSchema, operations.updateRole);
export const DELETE = apiRoute('deleteRole', 'Admin', validation.deleteRoleSchema, operations.deleteRole);
export function GET() { return methodNotAllowed(["PATCH", "DELETE"]); }
export function HEAD() { return methodNotAllowed(["PATCH", "DELETE"]); }
export function POST() { return methodNotAllowed(["PATCH", "DELETE"]); }
export function PUT() { return methodNotAllowed(["PATCH", "DELETE"]); }
export function OPTIONS() { return methodNotAllowed(["PATCH", "DELETE"]); }
