import type { ErrorResponse } from './contracts';

export class AppError extends Error {
  constructor(public status: number, public code: string, public details?: Record<string, string>, public retryAfter?: number) {
    super(code);
    this.name = 'AppError';
  }
}
const helperErrors: Record<string, Record<string, [number, string]>> = {
  changeOwnBatch: { 'Further batch changes require administrator approval': [409, 'batch_change_requires_approval'] },
  createCatalogueRequest: { 'A missing option must be requested from an editable draft': [409, 'invalid_state'] },
};
export function toAppError(error: unknown, operationId = ''): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof SyntaxError) return new AppError(400, 'malformed_json');
  const e = error as { code?: string; name?: string; message?: string } | null;
  const sqlCode = typeof e?.code === 'string' ? e.code : '';
  const status = ({ '23505': 409, '23514': 422, '23503': 422, '22P02': 400, '42501': 403, P0002: 404 } as Record<string, number>)[sqlCode];
  if (status) return new AppError(status, ({ 409: 'conflict', 422: 'validation_error', 400: 'bad_request', 403: 'forbidden', 404: 'not_found' })[status as 409]);
  const helper = sqlCode === 'P0001' && helperErrors[operationId]?.[e?.message ?? ''];
  if (helper) return new AppError(...helper);
  if (sqlCode === '57014' || sqlCode.startsWith('08') || ['ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET', 'ENOTFOUND', '53300', '57P01'].includes(sqlCode) || ['AbortError', 'TimeoutError'].includes(e?.name ?? '')) return new AppError(503, 'dependency_unavailable');
  return new AppError(500, 'internal_error');
}
export function errorResponse(error: unknown, requestId: string): Response {
  const e = toAppError(error);
  const value: ErrorResponse = { error: { code: e.code, message: e.status >= 500 ? 'Service unavailable' : e.code.replaceAll('_', ' '), request_id: requestId, ...(e.details ? { details: e.details } : {}) } };
  return Response.json(value, { status: e.status, headers: { 'Cache-Control': 'no-store', 'X-Request-ID': requestId, 'X-Content-Type-Options': 'nosniff', ...(e.retryAfter ? { 'Retry-After': String(e.retryAfter) } : {}) } });
}
