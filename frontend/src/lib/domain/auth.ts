import 'server-only';
import type { RequestContext } from '../http';
import type { Querier } from '../db';
import type { OperationInput } from '../validation';
import { endOtherSessions } from '../auth';
import { AppError, toAppError } from '../errors';
import { assertStudentSchool, studentAccount, studentAddresses } from '../student-email';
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
const passwordRefusals = ['password_weak', 'password_leaked', 'password_unchanged'] as const;
/** Mails a link that lets the owner of this exact inbox choose a password, whether or not the address has an account. */
async function sendPasswordLink(ctx: RequestContext, email: string): Promise<void> {
  const { exists } = await ctx.deps.auth.register({ email });
  if (exists) await ctx.deps.auth.requestPasswordReset(email);
}
/** The public list for the sign-up form, kept for 30 seconds. Registration itself always asks the database. */
const domainLists = new WeakMap<Querier, { until: number; domains: Promise<string[]> }>();
export const operations = {
  async allowedDomains(ctx: RequestContext) {
    const { db } = ctx.deps;
    let entry = domainLists.get(db);
    if (!entry || entry.until <= Date.now()) {
      const domains = db.query('SELECT domain FROM public.allowed_email_domains WHERE is_active ORDER BY domain').then(r => r.rows.map(row => row.domain as string));
      entry = { until: Date.now() + 30_000, domains };
      domainLists.set(db, entry);
      domains.catch(() => domainLists.delete(db));
    }
    return { domains: await entry.domains };
  },
  async register(ctx: RequestContext, input: OperationInput<'register'>) {
    if (!await allowed(ctx, input.body.email)) throw new AppError(422, 'email_domain_not_allowed');
    const { email } = input.body;
    const { exists } = await ctx.deps.auth.register({ email });
    // Only the owner of this inbox may set a password, through the reset link.
    if (exists) sendPublicAuthEmail(ctx, 'register', () => ctx.deps.auth.requestPasswordReset(email));
    return { verification_required: true as const, email };
  },
  async login(ctx: RequestContext, input: OperationInput<'login'>) {
    const { email, password } = input.body;
    // The password may have been chosen from the student's other address.
    const session = await ctx.deps.auth.login({ emails: await studentAddresses(ctx.deps.db, email), password });
    await endOtherSessions(ctx.deps.db, session.access_token);
    return session;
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
    const session = await ctx.deps.auth.exchangeAzureCode(input.body);
    await endOtherSessions(ctx.deps.db, session.access_token);
    return session;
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
      try { await ctx.deps.auth.changePassword(verification.access_token, { password: input.body.password }); }
      catch (error) {
        const refused = passwordRefusals.find(code => error instanceof AppError && error.code === code);
        if (!refused) throw error;
        // The link is spent, so the holder gets the session and sets another password with PATCH /auth/password.
        // Older sessions end there, once the password is set.
        return { ...verification, password_refused: refused };
      }
    }
    if ('access_token' in verification) await endOtherSessions(ctx.deps.db, verification.access_token);
    return verification;
  },
  async resendVerification(ctx: RequestContext, input: OperationInput<'resendVerification'>) {
    const { email } = input.body;
    sendPublicAuthEmail(ctx, 'resendVerification', async () => {
      if (await allowed(ctx, email)) await ctx.deps.auth.resend({ email });
    });
    return { verification_required: true as const, email };
  },
  async requestPasswordReset(ctx: RequestContext, input: OperationInput<'requestPasswordReset'>) {
    const { email } = input.body;
    sendPublicAuthEmail(ctx, 'requestPasswordReset', async () => {
      // A student may ask from an address that has no sign-in yet, for example after using Microsoft only.
      if (await studentAccount(ctx.deps.db, email)) await sendPasswordLink(ctx, email);
      else await ctx.deps.auth.requestPasswordReset(email);
    });
    return { accepted: true as const, email };
  },
  async requestEmailChange(ctx: RequestContext, input: OperationInput<'requestEmailChange'>) {
    const token = accessToken(ctx);
    if (!ctx.actor) throw new AppError(401, 'unauthorized');
    // The session belongs to the other address, so changing it would only cut that address off.
    if (ctx.actor.linked) throw new AppError(409, 'main_address_required');
    const { email } = input.body;
    const { rows } = await ctx.deps.db.query(`SELECT u.email,g.school_id FROM app_private.auth_user($1) u
      LEFT JOIN public.profiles p ON p.id=u.id LEFT JOIN public.programmes g ON g.id=p.programme_id`, [ctx.actor.id]);
    // The student's other addresses already open this account.
    if ((await studentAddresses(ctx.deps.db, email)).includes(rows[0]?.email?.toLowerCase())) return { verification_required: true as const };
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
    await endOtherSessions(ctx.deps.db, accessToken(ctx));
  },
  async beforeUserCreated(ctx: RequestContext, input: OperationInput<'beforeUserCreated'>) {
    if (!await allowed(ctx, input.body.user.email)) throw new AppError(403, 'email_domain_not_allowed');
    return {};
  },
};
