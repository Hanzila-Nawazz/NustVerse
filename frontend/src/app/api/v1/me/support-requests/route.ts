import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations as support } from '@/lib/domain/support';
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const POST = apiRoute('createSupport', 'Appeal', validation.createSupportSchema, support.createSupport);
export const GET = apiRoute('listMySupport', 'Appeal', validation.listMySupportSchema, support.listMySupport);
export function HEAD() { return methodNotAllowed(["POST", "GET"]); }
export function PUT() { return methodNotAllowed(["POST", "GET"]); }
export function PATCH() { return methodNotAllowed(["POST", "GET"]); }
export function DELETE() { return methodNotAllowed(["POST", "GET"]); }
export function OPTIONS() { return methodNotAllowed(["POST", "GET"]); }
