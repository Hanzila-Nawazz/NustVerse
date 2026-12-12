import 'server-only';
import type { Querier } from './db';
import { schoolLocked } from './errors';
/** The address Microsoft sign-in uses. */
const STUDENT_DOMAIN = 'student.nust.edu.pk';
// name.<programme letters><2-digit year><school abbreviation>, for example aakbar.bese24seecs.
// app_private.student_addresses uses the same pattern.
const studentLocal = /^[a-z][a-z0-9_-]*(?:\.[a-z0-9_-]+)*\.[a-z]{2,}\d{2}([a-z][a-z0-9]*)$/;
function split(email: string): { local: string; domain: string; suffix?: string } {
  const address = email.toLowerCase(), at = address.lastIndexOf('@'), local = address.slice(0, at);
  return { local, domain: address.slice(at + 1), suffix: studentLocal.exec(local)?.[1] };
}
/** The typed address first, then the same student's other addresses. Only the address and domain list decide. */
export async function studentAddresses(db: Querier, email: string): Promise<string[]> {
  if (!split(email).suffix) return [email];
  return (await db.query('SELECT app_private.student_addresses($1) AS addresses', [email])).rows[0]?.addresses ?? [email];
}
/** The account that a verified address opens: its own profile, or the one under the student's other address. */
export async function studentAccount(db: Querier, email: string | null | undefined): Promise<string | null> {
  if (!email || !split(email).suffix) return null;
  return (await db.query('SELECT app_private.student_account($1) AS id', [email])).rows[0]?.id ?? null;
}
/**
 * School lock for a verified student.nust.edu.pk address, which has no school mapping of its own.
 * Only a school with a mapped email domain locks, so NICE (its domains map to SCEE) stays unlocked.
 */
export async function studentSchool(db: Querier, email: string | null | undefined): Promise<string | null> {
  if (!email) return null;
  const { domain, suffix } = split(email);
  if (!suffix || domain !== STUDENT_DOMAIN) return null;
  const { rows } = await db.query(`SELECT s.id,EXISTS(SELECT 1 FROM public.allowed_email_domains d WHERE d.school_id=s.id) AS mapped
    FROM public.schools s WHERE lower(s.abbreviation)=$1`, [suffix]);
  return rows.length === 1 && rows[0].mapped === true ? rows[0].id : null;
}
/** Same rule as app_private.assert_profile_school: the locked school or an approved override for this domain. */
export async function assertStudentSchool(db: Querier, userId: string, email: string | null | undefined, schoolId: string | null | undefined): Promise<void> {
  if (!schoolId) return;
  const locked = await studentSchool(db, email);
  if (!locked || locked === schoolId) return;
  const { rows } = await db.query('SELECT 1 FROM public.school_change_overrides WHERE user_id=$1 AND email_domain=$2 AND school_id=$3', [userId, STUDENT_DOMAIN, schoolId]);
  if (!rows.length) throw schoolLocked();
}
