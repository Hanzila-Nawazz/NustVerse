import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations } from '@/lib/domain/admin';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const PATCH = apiRoute('updateAdminAllowedDomain', 'Admin', validation.updateAdminAllowedDomainSchema, operations.updateAdminAllowedDomain);
export function GET() { return methodNotAllowed(["PATCH"]); }
export function HEAD() { return methodNotAllowed(["PATCH"]); }
export function POST() { return methodNotAllowed(["PATCH"]); }
export function PUT() { return methodNotAllowed(["PATCH"]); }
export function DELETE() { return methodNotAllowed(["PATCH"]); }
export function OPTIONS() { return methodNotAllowed(["PATCH"]); }
