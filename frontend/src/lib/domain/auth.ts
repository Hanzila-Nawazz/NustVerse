import 'server-only';
import type { RequestContext } from '../http';
import type { OperationInput } from '../validation';
import { AppError } from '../errors';
async function allowed(ctx: RequestContext, email: string): Promise<boolean> {
  const result = await ctx.deps.db.query('SELECT app_private.is_allowed_registration_email($1) AS allowed', [email]);
  return result.rows[0]?.allowed === true;
}
export const operations = {
  async allowedDomains(ctx: RequestContext) { return { domains: (await ctx.deps.db.query('SELECT domain FROM public.allowed_email_domains WHERE is_active ORDER BY domain')).rows.map(r => r.domain as string) }; },
  async register(ctx: RequestContext, input: OperationInput<'register'>) {
    if (!await allowed(ctx, input.body.email)) throw new AppError(422, 'email_domain_not_allowed');
    return ctx.deps.auth.register(input.body);
  },
  async login(ctx: RequestContext, input: OperationInput<'login'>) { return ctx.deps.auth.login(input.body); },
  async refreshSession(ctx: RequestContext, input: OperationInput<'refreshSession'>) { return ctx.deps.auth.refresh(input.body); },
  async logout(ctx: RequestContext) { if (!ctx.accessToken) throw new AppError(401, 'unauthorized'); await ctx.deps.auth.logout(ctx.accessToken); },
  async verifyEmail(ctx: RequestContext, input: OperationInput<'verifyEmail'>) {
    if (ctx.deps.settings) {
      const { rows } = await ctx.deps.db.query('SELECT app_private.signup_token_current($1) AS current', [input.body.token_hash]);
      if (rows[0]?.current !== true) throw new AppError(401, 'unauthorized');
    }
    return ctx.deps.auth.verifyEmail(input.body);
  },
  async resendVerification(ctx: RequestContext, input: OperationInput<'resendVerification'>) {
    if (await allowed(ctx, input.body.email)) await ctx.deps.auth.resend(input.body);
    return { verification_required: true as const };
  },
  async beforeUserCreated(ctx: RequestContext, input: OperationInput<'beforeUserCreated'>) {
    if (!await allowed(ctx, input.body.user.email)) throw new AppError(403, 'email_domain_not_allowed');
    return {};
  },
};
