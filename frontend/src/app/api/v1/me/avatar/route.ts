import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations as profiles } from '@/lib/domain/profiles';
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const PUT = apiRoute('setAvatar', 'Verified', validation.setAvatarSchema, profiles.setAvatar);
export const DELETE = apiRoute('removeAvatar', 'Verified', validation.removeAvatarSchema, profiles.removeAvatar);
export function GET() { return methodNotAllowed(["PUT", "DELETE"]); }
export function HEAD() { return methodNotAllowed(["PUT", "DELETE"]); }
export function POST() { return methodNotAllowed(["PUT", "DELETE"]); }
export function PATCH() { return methodNotAllowed(["PUT", "DELETE"]); }
export function OPTIONS() { return methodNotAllowed(["PUT", "DELETE"]); }
