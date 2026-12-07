import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations as profiles } from '@/lib/domain/profiles';
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const GET = apiRoute('getMyProfile', 'Token', validation.getMyProfileSchema, profiles.getMyProfile);
export const PUT = apiRoute('upsertMyProfile', 'Verified', validation.upsertMyProfileSchema, profiles.upsertMyProfile);
export function HEAD() { return methodNotAllowed(["GET", "PUT"]); }
export function POST() { return methodNotAllowed(["GET", "PUT"]); }
export function PATCH() { return methodNotAllowed(["GET", "PUT"]); }
export function DELETE() { return methodNotAllowed(["GET", "PUT"]); }
export function OPTIONS() { return methodNotAllowed(["GET", "PUT"]); }
