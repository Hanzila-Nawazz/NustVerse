import type { ErrorResponse } from './contracts';

export class AppError extends Error {
  constructor(public status: number, public code: string, public details?: Record<string, string>, public retryAfter?: number) {
    super(code);
    this.name = 'AppError';
  }
}
export function schoolLocked(): AppError {
  return new AppError(422, 'school_locked_to_email_domain', { next_action: 'Submit a school_change support request with requested_school_id and reason; wait for administrator approval.' });
}
export class AzurePolicyError extends AppError {
  constructor(code: string) { super(403, code); }
}
const submitErrors: Record<string,[number,string]> = {
  'Idempotency key already used':[409,'idempotency_conflict'],
  'Resource cannot be submitted by this user in this state':[409,'invalid_state'],
  'Sharing rights confirmation required':[422,'validation_error'],
  'Complete the upload details before submission':[422,'validation_error'],
  'Resource type is inactive':[422,'validation_error'],
  'Complete all file uploads before submission':[422,'validation_error'],
  'Daily upload limit reached':[429,'upload_quota_exceeded'],
};
const helperErrors: Record<string, Record<string, [number, string]>> = {
  submitResource: submitErrors,
  editMetadata: {'Contribution cannot be edited in its current state':[409,'invalid_state']},
  reviewResource: {'Invalid review decision':[409,'invalid_state'],'A reason is required':[422,'validation_error']},
  reviewSupport: {'Request already reviewed':[409,'invalid_state'],'Decision and reason required':[422,'validation_error'],'Requester email domain changed; submit a new school change request':[409,'school_change_domain_changed']},
  changeOwnBatch: { 'Further batch changes require administrator approval': [409, 'batch_change_requires_approval'] },
  createCatalogueRequest: { 'A missing option must be requested from an editable draft': [409, 'invalid_state'] },
};
const busyErrors = /^timeout exceeded when trying to connect|^Query read timeout|^Connection terminated|max clients reached/;
export function toAppError(error: unknown, operationId = ''): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof SyntaxError) return new AppError(400, 'malformed_json');
  const e = error as { code?: string; name?: string; constraint?: string; message?: string } | null;
  const sqlCode = typeof e?.code === 'string' ? e.code : '';
  if (sqlCode === '23514' && e?.constraint === 'auth_email_change_allowed_domain') return new AppError(422, 'email_domain_not_allowed');
  if (sqlCode === '23514' && e?.constraint === 'profiles_email_domain_school_lock') return schoolLocked();
  const status = ({ '23505': 409, '23514': 422, '23503': 422, '22P02': 400, '42501': 403, P0002: 404 } as Record<string, number>)[sqlCode];
  if (status) return new AppError(status, ({ 409: 'conflict', 422: 'validation_error', 400: 'bad_request', 403: 'forbidden', 404: 'not_found' })[status as 409]);
  const helper = sqlCode === 'P0001' && helperErrors[operationId]?.[e?.message ?? ''];
  if (helper) return new AppError(helper[0],helper[1],undefined,helper[1]==='upload_quota_exceeded'?86400:undefined);
  if (sqlCode === '57014' || sqlCode.startsWith('08') || ['ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET', 'ENOTFOUND', '53300', '57P01'].includes(sqlCode) || ['AbortError', 'TimeoutError'].includes(e?.name ?? '')) return new AppError(503, 'dependency_unavailable');
  // The pool and the Supabase pooler report a full queue as plain errors. The caller can try again.
  if (busyErrors.test(e?.message ?? '')) return new AppError(503, 'dependency_unavailable', undefined, 2);
  return new AppError(500, 'internal_error');
}
export function errorResponse(error: unknown, requestId: string): Response {
  const e = toAppError(error);
  const value: ErrorResponse = { error: { code: e.code, message: e.status >= 500 ? 'Service unavailable' : e.code.replaceAll('_', ' '), request_id: requestId, ...(e.details ? { details: e.details } : {}) } };
  return Response.json(value, { status: e.status, headers: { 'Cache-Control': 'no-store', 'X-Request-ID': requestId, 'X-Content-Type-Options': 'nosniff', ...(e.retryAfter ? { 'Retry-After': String(e.retryAfter) } : {}) } });
}
