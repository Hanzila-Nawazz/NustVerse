import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations } from '@/lib/domain/admin';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const PUT = apiRoute('replaceScopes', 'Admin', validation.replaceScopesSchema, operations.replaceScopes);
export function GET() { return methodNotAllowed(["PUT"]); }
export function HEAD() { return methodNotAllowed(["PUT"]); }
export function POST() { return methodNotAllowed(["PUT"]); }
export function PATCH() { return methodNotAllowed(["PUT"]); }
export function DELETE() { return methodNotAllowed(["PUT"]); }
export function OPTIONS() { return methodNotAllowed(["PUT"]); }
