import { apiRoute, methodNotAllowed } from '@/lib/http';
import * as validation from '@/lib/validation';
import { operations } from '@/lib/domain/notifications';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const POST = apiRoute('readAllNotifications', 'Student', validation.readAllNotificationsSchema, operations.readAllNotifications);
export function GET() { return methodNotAllowed(["POST"]); }
export function HEAD() { return methodNotAllowed(["POST"]); }
export function PUT() { return methodNotAllowed(["POST"]); }
export function PATCH() { return methodNotAllowed(["POST"]); }
export function DELETE() { return methodNotAllowed(["POST"]); }
export function OPTIONS() { return methodNotAllowed(["POST"]); }
