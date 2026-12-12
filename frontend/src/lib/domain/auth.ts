import 'server-only';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import { AppError, toAppError } from '../errors';
import { assertStudentSchool, canonicalEmail } from '../student-email';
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
    const email = await canonicalEmail(ctx.deps.db, input.body.email);
    const { exists } = await ctx.deps.auth.register({ email });
    // Only the owner of this inbox may set a password, through the reset link.
    if (exists) sendPublicAuthEmail(ctx, 'register', () => ctx.deps.auth.requestPasswordReset(email));
    return { verification_required: true as const, email };
  },
  async login(ctx: RequestContext, input: OperationInput<'login'>) {
    const { email, password } = input.body;
    const canonical = await canonicalEmail(ctx.deps.db, email);
    // Older accounts were verified on the school address and keep working with it.
    return ctx.deps.auth.login({ email: canonical, password, ...(canonical !== email ? { fallbackEmail: email } : {}) });
  },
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
    // A password set before the inbox was confirmed could belong to someone else, so the link holder always chooses it.
    if (input.body.type === 'signup' || input.body.type === 'recovery') {
      if (!('access_token' in verification)) throw new AppError(401, 'unauthorized');
      await ctx.deps.auth.changePassword(verification.access_token, { password: input.body.password });
    }
    return verification;
  },
  async resendVerification(ctx: RequestContext, input: OperationInput<'resendVerification'>) {
    const email = await canonicalEmail(ctx.deps.db, input.body.email);
    sendPublicAuthEmail(ctx, 'resendVerification', async () => {
      if (await allowed(ctx, email)) await ctx.deps.auth.resend({ email });
    });
    return { verification_required: true as const, email };
  },
  async requestPasswordReset(ctx: RequestContext, input: OperationInput<'requestPasswordReset'>) {
    const email = await canonicalEmail(ctx.deps.db, input.body.email);
    // Auth mails only addresses that have an account, so an older school-address account still gets its own link.
    for (const address of new Set([email, input.body.email])) {
      sendPublicAuthEmail(ctx, 'requestPasswordReset', () => ctx.deps.auth.requestPasswordReset(address));
    }
    return { accepted: true as const, email };
  },
  async requestEmailChange(ctx: RequestContext, input: OperationInput<'requestEmailChange'>) {
    const token = accessToken(ctx);
    if (!ctx.actor) throw new AppError(401, 'unauthorized');
    const email = await canonicalEmail(ctx.deps.db, input.body.email);
    const { rows } = await ctx.deps.db.query(`SELECT u.email,g.school_id FROM app_private.auth_user($1) u
      LEFT JOIN public.profiles p ON p.id=u.id LEFT JOIN public.programmes g ON g.id=p.programme_id`, [ctx.actor.id]);
    // The student's own other address is the address this account already uses.
    if (rows[0]?.email?.toLowerCase() === email) return { verification_required: true as const };
    await ctx.deps.db.query('SELECT app_private.assert_email_change($1,$2)', [ctx.actor.id, email]);
    await assertStudentSchool(ctx.deps.db, ctx.actor.id, email, rows[0]?.school_id);
    await ctx.deps.auth.requestEmailChange(token, email);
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
