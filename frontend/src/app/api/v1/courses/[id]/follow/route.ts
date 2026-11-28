import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations } from '@/lib/domain/notifications';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const PUT = apiRoute('follow', 'Student', validation.followSchema, operations.follow);
export const DELETE = apiRoute('unfollow', 'Student', validation.unfollowSchema, operations.unfollow);
export function GET() { return methodNotAllowed(["PUT", "DELETE"]); }
export function HEAD() { return methodNotAllowed(["PUT", "DELETE"]); }
export function POST() { return methodNotAllowed(["PUT", "DELETE"]); }
export function PATCH() { return methodNotAllowed(["PUT", "DELETE"]); }
export function OPTIONS() { return methodNotAllowed(["PUT", "DELETE"]); }
