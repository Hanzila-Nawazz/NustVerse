import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations } from '@/lib/domain/admin';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const DELETE = apiRoute('unlinkInstructorsSchools', 'Admin', validation.unlinkInstructorsSchoolsSchema, operations.unlinkInstructorsSchools);
export function GET() { return methodNotAllowed(["DELETE"]); }
export function HEAD() { return methodNotAllowed(["DELETE"]); }
export function POST() { return methodNotAllowed(["DELETE"]); }
export function PUT() { return methodNotAllowed(["DELETE"]); }
export function PATCH() { return methodNotAllowed(["DELETE"]); }
export function OPTIONS() { return methodNotAllowed(["DELETE"]); }
