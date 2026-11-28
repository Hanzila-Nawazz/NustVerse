import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations } from '@/lib/domain/interactions';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const PUT = apiRoute('addHelpful', 'Student', validation.addHelpfulSchema, operations.addHelpful);
export const DELETE = apiRoute('removeHelpful', 'Student', validation.removeHelpfulSchema, operations.removeHelpful);
export function GET() { return methodNotAllowed(["PUT", "DELETE"]); }
export function HEAD() { return methodNotAllowed(["PUT", "DELETE"]); }
export function POST() { return methodNotAllowed(["PUT", "DELETE"]); }
export function PATCH() { return methodNotAllowed(["PUT", "DELETE"]); }
export function OPTIONS() { return methodNotAllowed(["PUT", "DELETE"]); }
