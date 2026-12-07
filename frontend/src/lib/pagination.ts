import { AppError } from './errors';
import type { ListResponse } from './contracts';
function integer(search: URLSearchParams, key: string, fallback: number, max: number): number {
  const values = search.getAll(key);
  if (!values.length) return fallback;
  if (values.length !== 1 || !/^[1-9]\d*$/.test(values[0]) || Number(values[0]) > max) throw new AppError(400, 'bad_request');
  return Number(values[0]);
}
export function parsePage(search: URLSearchParams) {
  const page = integer(search, 'page', 1, 500);
  const per_page = integer(search, 'per_page', 20, 100);
  return { page, per_page, offset: (page - 1) * per_page };
}
export function parseSearchPage(search: URLSearchParams): number {
  const p = parsePage(search);
  if (p.per_page !== 20) throw new AppError(400, 'bad_request');
  return p.page;
}
export function listResponse<T>(items: T[], page: number, perPage: number, total?: number, hasMore?: boolean): ListResponse<T> {
  if (total === undefined && hasMore === undefined) throw new Error('Pagination requires total or lookahead');
  return { items, pagination: { page, per_page: perPage, ...(total === undefined ? {} : { total }), has_more: hasMore ?? page * perPage < total! } };
}
