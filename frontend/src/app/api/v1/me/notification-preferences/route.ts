import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations } from '@/lib/domain/notifications';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const GET = apiRoute('getPreferences', 'Student', validation.getPreferencesSchema, operations.getPreferences);
export const PUT = apiRoute('putPreferences', 'Student', validation.putPreferencesSchema, operations.putPreferences);
export function HEAD() { return methodNotAllowed(["GET", "PUT"]); }
export function POST() { return methodNotAllowed(["GET", "PUT"]); }
export function PATCH() { return methodNotAllowed(["GET", "PUT"]); }
export function DELETE() { return methodNotAllowed(["GET", "PUT"]); }
export function OPTIONS() { return methodNotAllowed(["GET", "PUT"]); }
