import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations as catalogue } from '@/lib/domain/catalogue';
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const POST = apiRoute('reviewCatalogueRequest', 'Reviewer', validation.reviewCatalogueRequestSchema, catalogue.reviewCatalogueRequest);
export function GET() { return methodNotAllowed(["POST"]); }
export function HEAD() { return methodNotAllowed(["POST"]); }
export function PUT() { return methodNotAllowed(["POST"]); }
export function PATCH() { return methodNotAllowed(["POST"]); }
export function DELETE() { return methodNotAllowed(["POST"]); }
export function OPTIONS() { return methodNotAllowed(["POST"]); }
