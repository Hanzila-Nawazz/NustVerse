import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations } from '@/lib/domain/interactions';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const PUT = apiRoute('addBookmark', 'Student', validation.addBookmarkSchema, operations.addBookmark);
export const DELETE = apiRoute('removeBookmark', 'Student', validation.removeBookmarkSchema, operations.removeBookmark);
export function GET() { return methodNotAllowed(["PUT", "DELETE"]); }
export function HEAD() { return methodNotAllowed(["PUT", "DELETE"]); }
export function POST() { return methodNotAllowed(["PUT", "DELETE"]); }
export function PATCH() { return methodNotAllowed(["PUT", "DELETE"]); }
export function OPTIONS() { return methodNotAllowed(["PUT", "DELETE"]); }
