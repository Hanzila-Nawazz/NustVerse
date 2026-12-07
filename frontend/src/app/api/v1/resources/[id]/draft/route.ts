import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations } from '@/lib/domain/resources';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const PATCH = apiRoute('updateDraft', 'Owner', validation.updateDraftSchema, operations.updateDraft);
export const DELETE = apiRoute('deleteDraft', 'Owner', validation.deleteDraftSchema, operations.deleteDraft);
export function GET() { return methodNotAllowed(["PATCH", "DELETE"]); }
export function HEAD() { return methodNotAllowed(["PATCH", "DELETE"]); }
export function POST() { return methodNotAllowed(["PATCH", "DELETE"]); }
export function PUT() { return methodNotAllowed(["PATCH", "DELETE"]); }
export function OPTIONS() { return methodNotAllowed(["PATCH", "DELETE"]); }
