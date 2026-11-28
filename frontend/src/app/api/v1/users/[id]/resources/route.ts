import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations as resources } from '@/lib/domain/resources';
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const GET = apiRoute('listUserResources', 'Student', validation.listUserResourcesSchema, resources.listUserResources);
export function HEAD() { return methodNotAllowed(["GET"]); }
export function POST() { return methodNotAllowed(["GET"]); }
export function PUT() { return methodNotAllowed(["GET"]); }
export function PATCH() { return methodNotAllowed(["GET"]); }
export function DELETE() { return methodNotAllowed(["GET"]); }
export function OPTIONS() { return methodNotAllowed(["GET"]); }
