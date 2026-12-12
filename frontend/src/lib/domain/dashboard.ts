import 'server-only';
import type { PoolClient } from 'pg';
import type { RequestContext } from '../http';
import type { DashboardStats } from '../contracts';
import type { OperationInput } from '../validation';
import { actorTx, omitNulls } from './context';

// Every series is bucketed in the platform upload timezone, like the upload quota, so a "day" means the
// same thing on every screen. The week runs Monday to Sunday; the week before it is returned only as totals.
// `weeks` is the bound placeholder holding weeks_ago (0 to 8): the selected week starts that many weeks back.
const week = (weeks: '$1' | '$2') => `WITH s AS (SELECT upload_timezone AS tz,
  date_trunc('week', timezone(upload_timezone, now()))::date - 7 * ${weeks}::int AS ws,
  timezone(upload_timezone, now())::date AS today FROM public.platform_settings LIMIT 1),
 b AS (SELECT tz, ws, today, ((ws - 7)::timestamp AT TIME ZONE tz) AS lo, (ws::timestamp AT TIME ZONE tz) AS mid,
  ((ws + 7)::timestamp AT TIME ZONE tz) AS hi FROM s)`;
const followedNew = `FROM public.resources r JOIN public.course_offerings o ON o.id=r.offering_id
 JOIN public.course_follows f ON f.course_id=o.course_id AND f.user_id=$1
 JOIN public.courses c ON c.id=o.course_id LEFT JOIN public.resource_types t ON t.id=r.resource_type_id, b
 WHERE r.status='published'`;
const perDay = (source: string, column: string, owner: string) =>
  `SELECT timezone(b.tz, x.${column})::date AS day, count(*)::int AS n FROM ${source} x, b
   WHERE x.${owner}=$1 AND x.${column}>=b.lo AND x.${column}<b.hi GROUP BY 1`;

/** Consecutive active days ending today, or ending yesterday when today has no activity yet. */
export function streakDays(activeDates: string[], today: string): number {
  const active = new Set(activeDates);
  const cursor = new Date(`${today}T00:00:00Z`);
  const key = () => cursor.toISOString().slice(0, 10);
  if (!active.has(key())) cursor.setUTCDate(cursor.getUTCDate() - 1);
  let days = 0;
  while (active.has(key())) { days += 1; cursor.setUTCDate(cursor.getUTCDate() - 1); }
  return days;
}

type DayRow = { date: string; is_current: boolean; new_files: number; downloads: number; bookmarks: number; actions: number };

async function dailySeries(tx: PoolClient, userId: string, weeksAgo: number) {
  const rows = (await tx.query(`${week('$2')},
 days AS (SELECT (b.ws - 7 + g)::date AS day FROM b, generate_series(0, 13) g),
 dl AS (${perDay('public.resource_downloads', 'created_at', 'user_id')}),
 bm AS (${perDay('public.bookmarks', 'created_at', 'user_id')}),
 hv AS (${perDay('public.helpful_votes', 'created_at', 'user_id')}),
 up AS (${perDay('public.resources', 'first_submitted_at', 'uploader_id')}),
 nf AS (SELECT timezone(b.tz, r.published_at)::date AS day, count(*)::int AS n ${followedNew}
   AND r.published_at>=b.lo AND r.published_at<b.hi GROUP BY 1)
SELECT to_char(d.day, 'YYYY-MM-DD') AS date, d.day >= b.ws AS is_current,
 coalesce(nf.n, 0) AS new_files, coalesce(dl.n, 0) AS downloads, coalesce(bm.n, 0) AS bookmarks,
 coalesce(dl.n, 0) + coalesce(bm.n, 0) + coalesce(hv.n, 0) + coalesce(up.n, 0) AS actions
FROM days d CROSS JOIN b LEFT JOIN dl ON dl.day=d.day LEFT JOIN bm ON bm.day=d.day LEFT JOIN hv ON hv.day=d.day
 LEFT JOIN up ON up.day=d.day LEFT JOIN nf ON nf.day=d.day ORDER BY d.day`, [userId, weeksAgo])).rows as DayRow[];
  const current = rows.filter(row => row.is_current).map(row => ({
    date: row.date, new_files: row.new_files, downloads: row.downloads, bookmarks: row.bookmarks, actions: row.actions,
  }));
  const previous = rows.filter(row => !row.is_current).reduce(
    (sum, row) => ({ new_files: sum.new_files + row.new_files, downloads: sum.downloads + row.downloads,
      bookmarks: sum.bookmarks + row.bookmarks, actions: sum.actions + row.actions }),
    { new_files: 0, downloads: 0, bookmarks: 0, actions: 0 });
  return { days: current, previous_week: previous };
}

export const operations = {
  async getDashboardStats(ctx: RequestContext, input: OperationInput<'getDashboardStats'>): Promise<DashboardStats> {
    const weeksAgo = input.query.weeks_ago;
    return actorTx(ctx, 'Student', true, async (tx, actor) => {
      const meta = (await tx.query(`${week('$1')} SELECT tz AS timezone, to_char(ws, 'YYYY-MM-DD') AS week_start,
 to_char(today, 'YYYY-MM-DD') AS today FROM b`, [weeksAgo])).rows[0] as { timezone: string; week_start: string; today: string } | undefined;
      if (!meta) throw new Error('platform_settings row missing');
      const series = await dailySeries(tx, actor.id, weeksAgo);

      const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
      const cells = (await tx.query(`${week('$2')} SELECT (timezone(b.tz, r.published_at)::date - b.ws) AS day_index,
 extract(hour FROM timezone(b.tz, r.published_at))::int AS hour, count(*)::int AS n ${followedNew}
 AND r.published_at>=b.mid AND r.published_at<b.hi GROUP BY 1, 2`, [actor.id, weeksAgo])).rows as { day_index: number; hour: number; n: number }[];
      for (const cell of cells) if (grid[cell.day_index] && cell.hour >= 0 && cell.hour < 24) grid[cell.day_index][cell.hour] = cell.n;

      const newFiles = (await tx.query(`${week('$2')} SELECT r.id AS resource_id, r.title, c.code AS course_code,
 t.name AS resource_type_name, r.published_at ${followedNew} AND r.published_at>=b.mid AND r.published_at<b.hi
 ORDER BY r.published_at DESC, r.id DESC LIMIT 8`, [actor.id, weeksAgo])).rows;

      const counts = (await tx.query(`SELECT
 count(*) FILTER (WHERE status='published')::int AS published,
 count(*) FILTER (WHERE status IN ('processing','pending_review'))::int AS in_review,
 count(*) FILTER (WHERE status='changes_requested')::int AS changes_requested,
 count(*) FILTER (WHERE status<>'draft')::int AS total,
 (SELECT count(*)::int FROM public.course_follows WHERE user_id=$1) AS followed_courses
 FROM public.resources WHERE uploader_id=$1`, [actor.id])).rows[0] as
        { published: number; in_review: number; changes_requested: number; total: number; followed_courses: number };

      // The streak is always counted up to today, so this query binds weeks_ago 0 and only uses the timezone.
      const active = (await tx.query(`${week('$2')} SELECT DISTINCT to_char(timezone(b.tz, a.t)::date, 'YYYY-MM-DD') AS day FROM (
 SELECT created_at AS t FROM public.resource_downloads WHERE user_id=$1
 UNION ALL SELECT created_at FROM public.bookmarks WHERE user_id=$1
 UNION ALL SELECT created_at FROM public.helpful_votes WHERE user_id=$1
 UNION ALL SELECT first_submitted_at FROM public.resources WHERE uploader_id=$1 AND first_submitted_at IS NOT NULL
) a, b WHERE a.t >= now() - interval '120 days'`, [actor.id, 0])).rows as { day: string }[];

      const { followed_courses, ...uploads } = counts;
      return omitNulls({
        ...meta,
        weeks_ago: weeksAgo,
        days: series.days,
        previous_week: series.previous_week,
        new_files_by_hour: grid,
        new_files: newFiles,
        uploads,
        followed_courses,
        streak_days: streakDays(active.map(row => row.day), meta.today),
      }) as DashboardStats;
    });
  },
};
