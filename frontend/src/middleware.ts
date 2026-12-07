import { NextRequest, NextResponse } from 'next/server';
import { matchEndpoint, allowedMethods } from './lib/endpoint-manifest';
export function middleware(request: NextRequest): NextResponse {
  const supplied = request.headers.get('x-request-id') ?? '';
  const id = /^[a-zA-Z0-9_-]{8,64}$/.test(supplied) ? supplied : crypto.randomUUID();
  const origin = request.headers.get('origin');
  const origins = (process.env.CORS_ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim());
  const headers = new Headers(request.headers); headers.set('x-request-id',id);
  const pathname = request.nextUrl.pathname === "/api/docs" ? "/api/v1/docs" : request.nextUrl.pathname;
  const endpoint = matchEndpoint(pathname);
  const allowed = allowedMethods(pathname);
  const fail = (status: number, code: string) => NextResponse.json({ error: { code,message: code.replaceAll('_',' '),request_id:id } },{ status });
  let response: NextResponse;
  if (!endpoint || (['Hook','Internal'].includes(endpoint.guard) && process.env.API_PRIVATE_ROUTES_ENABLED !== 'true')) response = fail(404,'not_found');
  else if (origin && !origins.includes(origin)) response = fail(403,'forbidden');
  else if (request.method === 'OPTIONS') {
    const requested = request.headers.get('access-control-request-method');
    const requestedHeaders = (request.headers.get('access-control-request-headers') ?? '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
    if ((requested && !allowed.includes(requested)) || requestedHeaders.some(h => !['authorization','content-type','idempotency-key','x-request-id'].includes(h))) response = fail(403,'forbidden');
    else {
      response = new NextResponse(null,{status:204});
      response.headers.set('Access-Control-Allow-Methods',[...allowed,'OPTIONS'].join(', '));
      response.headers.set('Access-Control-Allow-Headers','Authorization, Content-Type, Idempotency-Key, X-Request-ID');
      response.headers.set('Access-Control-Max-Age','600');
    }
  } else if (!allowed.includes(request.method)) { response=fail(405,'method_not_allowed'); response.headers.set('Allow',[...allowed,'OPTIONS'].join(', ')); }
  else response=NextResponse.next({request:{headers}});
  response.headers.set('X-Request-ID',id);
  response.headers.set('X-Content-Type-Options','nosniff');
  response.headers.set('Referrer-Policy','no-referrer');
  response.headers.set('Cache-Control','no-store');
  if (origin && origins.includes(origin)) { response.headers.set('Access-Control-Allow-Origin',origin); response.headers.set('Access-Control-Expose-Headers','X-Request-ID, Retry-After'); response.headers.set('Vary','Origin'); }
  return response;
}
export const config = { matcher: ['/api/v1/:path*', '/api/docs'] };
