import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations } from '@/lib/domain/accounts';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const GET = apiRoute('listSuspensionRequests', 'Admin', validation.listSuspensionRequestsSchema, operations.listSuspensionRequests);
export function HEAD() { return methodNotAllowed(["GET"]); }
export function POST() { return methodNotAllowed(["GET"]); }
export function PUT() { return methodNotAllowed(["GET"]); }
export function PATCH() { return methodNotAllowed(["GET"]); }
export function DELETE() { return methodNotAllowed(["GET"]); }
export function OPTIONS() { return methodNotAllowed(["GET"]); }
