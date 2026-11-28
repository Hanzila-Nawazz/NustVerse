import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations } from '@/lib/domain/admin';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const POST = apiRoute('createAdminAllowedDomain', 'Admin', validation.createAdminAllowedDomainSchema, operations.createAdminAllowedDomain);
export const GET = apiRoute('adminDomains', 'Admin', validation.adminDomainsSchema, operations.adminDomains);
export function HEAD() { return methodNotAllowed(["POST", "GET"]); }
export function PUT() { return methodNotAllowed(["POST", "GET"]); }
export function PATCH() { return methodNotAllowed(["POST", "GET"]); }
export function DELETE() { return methodNotAllowed(["POST", "GET"]); }
export function OPTIONS() { return methodNotAllowed(["POST", "GET"]); }
