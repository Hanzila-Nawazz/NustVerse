import 'server-only';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import { AppError, toAppError } from '../errors';
async function allowed(ctx: RequestContext, email: string): Promise<boolean> {
  const result = await ctx.deps.db.query('SELECT app_private.is_allowed_registration_email($1) AS allowed', [email]);
  return result.rows[0]?.allowed === true;
}
function accessToken(ctx: RequestContext): string {
  if (!ctx.accessToken) throw new AppError(401, 'unauthorized');
  return ctx.accessToken;
}
function sendPublicAuthEmail(ctx: RequestContext, operation: string, send: () => Promise<void>): void {
  ctx.deps.afterResponse(async () => {
    try { await send(); }
    catch (error) {
      console.error('Auth email delivery failed', { operation, request_id: ctx.requestId, code: toAppError(error).code });
    }
  });
}
export const operations = {
  async allowedDomains(ctx: RequestContext) { return { domains: (await ctx.deps.db.query('SELECT domain FROM public.allowed_email_domains WHERE is_active ORDER BY domain')).rows.map(r => r.domain as string) }; },
  async register(ctx: RequestContext, input: OperationInput<'register'>) {
    if (!await allowed(ctx, input.body.email)) throw new AppError(422, 'email_domain_not_allowed');
    return ctx.deps.auth.register(input.body);
  },
  async login(ctx: RequestContext, input: OperationInput<'login'>) { return ctx.deps.auth.login(input.body); },
  async startAzureOAuth(ctx: RequestContext, input: OperationInput<'startAzureOAuth'>) {
    const config = ctx.deps.config();
    const { redirect_origin, code_challenge } = input.body;
    const origins = [new URL(config.AUTH_CONFIRM_REDIRECT_URL).origin, ...config.CORS_ALLOWED_ORIGINS];
    if (!origins.includes(redirect_origin)) throw new AppError(422, 'oauth_redirect_not_allowed');
    const url = new URL(`${config.SUPABASE_JWT_ISSUER.replace(/\/$/, '')}/authorize`);
    url.search = new URLSearchParams({
      provider: 'azure',
      // GoTrue adds openid to the Azure provider's comma-separated scope list.
      scopes: 'email,profile',
      redirect_to: new URL('/auth/callback', redirect_origin).href,
      code_challenge,
      code_challenge_method: 's256',
    }).toString();
    return { authorize_url: url.href };
  },
  async finishAzureOAuth(ctx: RequestContext, input: OperationInput<'finishAzureOAuth'>) {
    return ctx.deps.auth.exchangeAzureCode(input.body);
  },
  async refreshSession(ctx: RequestContext, input: OperationInput<'refreshSession'>) { return ctx.deps.auth.refresh(input.body); },
  async logout(ctx: RequestContext) { await ctx.deps.auth.logout(accessToken(ctx)); },
  async verifyEmail(ctx: RequestContext, input: OperationInput<'verifyEmail'>) {
    const { type, token_hash } = input.body;
    if (type === 'signup') {
      const { rows } = await ctx.deps.db.query('SELECT app_private.signup_token_current($1) AS current', [token_hash]);
      if (rows[0]?.current !== true) throw new AppError(401, 'unauthorized');
    }
    const verification = await ctx.deps.auth.verifyEmail({ type, token_hash });
    if (input.body.type === 'recovery') {
      if (!('access_token' in verification)) throw new AppError(401, 'unauthorized');
      await ctx.deps.auth.changePassword(verification.access_token, { password: input.body.password });
    }
    return verification;
  },
  async resendVerification(ctx: RequestContext, input: OperationInput<'resendVerification'>) {
    sendPublicAuthEmail(ctx, 'resendVerification', async () => {
      if (await allowed(ctx, input.body.email)) await ctx.deps.auth.resend(input.body);
    });
    return { verification_required: true as const };
  },
  async requestPasswordReset(ctx: RequestContext, input: OperationInput<'requestPasswordReset'>) {
    sendPublicAuthEmail(ctx, 'requestPasswordReset', () => ctx.deps.auth.requestPasswordReset(input.body.email));
    return { accepted: true as const };
  },
  async requestEmailChange(ctx: RequestContext, input: OperationInput<'requestEmailChange'>) {
    const token = accessToken(ctx);
    if (!ctx.actor) throw new AppError(401, 'unauthorized');
    await ctx.deps.db.query('SELECT app_private.assert_email_change($1,$2)', [ctx.actor.id, input.body.email]);
    await ctx.deps.auth.requestEmailChange(token, input.body.email);
    return { verification_required: true as const };
  },
  async requestReauthentication(ctx: RequestContext) {
    await ctx.deps.auth.requestReauthentication(accessToken(ctx));
    return { verification_required: true as const };
  },
  async changePassword(ctx: RequestContext, input: OperationInput<'changePassword'>) {
    await ctx.deps.auth.changePassword(accessToken(ctx), input.body);
  },
  async beforeUserCreated(ctx: RequestContext, input: OperationInput<'beforeUserCreated'>) {
    if (!await allowed(ctx, input.body.user.email)) throw new AppError(403, 'email_domain_not_allowed');
    return {};
  },
};
