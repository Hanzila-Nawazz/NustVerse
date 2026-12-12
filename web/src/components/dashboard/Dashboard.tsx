"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import campusPhoto from "@/assets/nust-h12-campus.webp";
import { ResourceDetailDrawer } from "@/components/browse/ResourceDetailDrawer";
import { CountUp } from "@/components/motion/CountUp";
import { Icon } from "@/components/ui/Icon";
import { api } from "@/lib/api";
import { courseShort } from "@/lib/courseLabel";
import type { DashboardStats, Profile } from "@/lib/api-types";
import { sampleStats } from "./sample";
import { IfAllowed } from "@/lib/staffSession";
import styles from "./Dashboard.module.css";

const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** Oldest week a student can look back to, matching the API limit on weeks_ago. */
const maxWeeksAgo = 8;

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

function change(now: number, before: number, older: boolean) {
  const against = older ? "the week before" : "last week";
  if (!before) return now ? (older ? "None the week before" : "New this week") : `Same as ${against}`;
  const percent = Math.round(((now - before) / before) * 100);
  return `${percent >= 0 ? "+" : ""}${percent}% vs ${against}`;
}

/** The Monday `weeks` weeks before a YYYY-MM-DD week start, or "" when the start is unknown. */
function weeksBefore(weekStart: string, weeks: number) {
  const date = new Date(`${weekStart}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "";
  date.setUTCDate(date.getUTCDate() - 7 * weeks);
  return date.toISOString().slice(0, 10);
}

/** "This week" for the current week, "Week of 30 Nov" for an older one. */
function weekLabel(weekStart: string, weeksAgo: number) {
  if (!weeksAgo) return "This week";
  const date = new Date(`${weekStart}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return `${weeksAgo} ${weeksAgo === 1 ? "week" : "weeks"} ago`;
  return `Week of ${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`;
}

function Card({ icon, title, sub, className, children, index, range = "This week" }: {
  icon: Parameters<typeof Icon>[0]["name"]; title: string; sub: string; className?: string; children: ReactNode; index: number;
  range?: string;
}) {
  return (
    <section className={`${styles.card} ${className ?? ""}`} style={{ ["--i" as string]: index }} aria-label={title}>
      <header className={styles.cardHead}>
        <span className={styles.tile}><Icon name={icon} size={16} /></span>
        <span className={styles.cardTitles}>
          <span className={styles.cardTitle}>{title}</span>
          <span className={styles.cardSub}>{sub}</span>
        </span>
        <span className={styles.range}>{range}</span>
      </header>
      {children}
    </section>
  );
}

/** Smooth path through the points (Catmull-Rom converted to cubic Bezier). */
function smoothPath(points: [number, number][]) {
  if (points.length < 2) return "";
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
  }
  return d;
}

function AreaChart({ values }: { values: number[] }) {
  const width = 320;
  const height = 120;
  const max = Math.max(1, ...values);
  const points = values.map((value, i) => [
    (i / Math.max(1, values.length - 1)) * width,
    height - 10 - (value / max) * (height - 30),
  ] as [number, number]);
  const line = smoothPath(points);
  return (
    <svg className={styles.area} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="nv-area" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#2f7bf5" stopOpacity="0.35" />
          <stop offset="1" stopColor="#2f7bf5" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path className={styles.areaFill} d={`${line} L${width},${height} L0,${height} Z`} fill="url(#nv-area)" />
      <path className={styles.areaLine} d={line} pathLength={1} />
    </svg>
  );
}

function ActivityChart({ days, todayIndex }: { days: DashboardStats["days"]; todayIndex: number }) {
  const width = 640;
  const height = 150;
  const max = Math.max(1, ...days.map((day) => Math.max(day.new_files, day.actions)));
  const slot = width / days.length;
  // Highlight today and the two busiest days for new files.
  const busiest = new Set([...days].map((day, i) => ({ n: day.new_files, i })).filter((d) => d.n > 0)
    .sort((a, b) => b.n - a.n).slice(0, 2).map((d) => d.i));
  const points = days.map((day, i) => [slot * i + slot / 2, height - 8 - (day.actions / max) * (height - 28)] as [number, number]);
  return (
    <div className={styles.activity}>
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
        {[0.25, 0.5, 0.75].map((f) => <line key={f} className={styles.grid} x1="0" x2={width} y1={height * f} y2={height * f} />)}
        {days.map((day, i) => {
          const barHeight = Math.max(4, (day.new_files / max) * (height - 28));
          return (
            <rect key={day.date} className={i === todayIndex || busiest.has(i) ? styles.barHot : styles.bar}
              x={slot * i + slot * 0.28} y={height - 8 - barHeight} width={slot * 0.44} height={barHeight} rx="6"
              style={{ ["--i" as string]: i }} />
          );
        })}
        <path className={styles.activityLine} d={smoothPath(points)} pathLength={1} />
        {points.map(([x, y], i) => <circle key={days[i].date} className={styles.dot} cx={x} cy={y} r="4.5" />)}
      </svg>
      <div className={styles.axis}>{dayNames.map((name) => <span key={name}>{name}</span>)}</div>
      <div className={styles.legend}>
        <span><i className={styles.legendBar} />New files in your courses</span>
        <span><i className={styles.legendLine} />Your activity</span>
      </div>
    </div>
  );
}

function DotMap({ grid }: { grid: number[][] }) {
  // Two-hour bins keep the map readable: 12 rows by 7 days.
  const bins = grid.map((hours) => Array.from({ length: 12 }, (_, b) => hours[b * 2] + hours[b * 2 + 1]));
  const max = Math.max(1, ...bins.flat());
  const level = (n: number) => (n === 0 ? 0 : n / max > 0.66 ? 3 : n / max > 0.33 ? 2 : 1);
  return (
    <div className={styles.map}>
      <div className={styles.mapHours} aria-hidden="true">
        {["12a", "", "4a", "", "8a", "", "12p", "", "4p", "", "8p", ""].map((label, i) => <span key={i}>{label}</span>)}
      </div>
      <div className={styles.mapGrid} role="img" aria-label="New files in your courses by day and time of day">
        {bins.map((day, d) => (
          <div key={dayNames[d]} className={styles.mapDay}>
            {day.map((n, b) => <i key={b} data-level={level(n)} style={{ ["--i" as string]: d + b / 3 }} />)}
            <span>{dayNames[d]}</span>
          </div>
        ))}
      </div>
      <div className={styles.mapLegend}>
        <span><i data-level="3" />High</span><span><i data-level="2" />Medium</span><span><i data-level="1" />Low</span>
      </div>
    </div>
  );
}

function Ring({ value, total, label, tone }: { value: number; total: number; label: string; tone: string }) {
  const percent = total ? Math.round((value / total) * 100) : 0;
  const circumference = 2 * Math.PI * 34;
  return (
    <div className={styles.ring}>
      <svg viewBox="0 0 84 84" aria-hidden="true">
        <circle className={styles.ringTrack} cx="42" cy="42" r="34" />
        <circle className={styles.ringValue} cx="42" cy="42" r="34" data-tone={tone}
          style={{ ["--dash" as string]: `${(percent / 100) * circumference} ${circumference}` }} />
      </svg>
      <span className={styles.ringPercent}><CountUp value={percent} />%</span>
      <span className={styles.ringLabel}>{label}</span>
      <span className={styles.ringCount}>{value} {value === 1 ? "file" : "files"}</span>
    </div>
  );
}

/** YYYY-MM-DD of an instant in the platform timezone (falls back to the browser's). */
function dayKey(iso: string, timeZone: string) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || undefined }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat("en-CA").format(new Date(iso));
  }
}

function clock(iso: string, timeZone: string) {
  const options: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hour12: false };
  try {
    return new Date(iso).toLocaleTimeString("en-GB", { ...options, timeZone: timeZone || undefined });
  } catch {
    return new Date(iso).toLocaleTimeString("en-GB", options);
  }
}

/** Seven day buttons; picking one lists that day's new files in your courses. Arrows step back up to 8 weeks. */
function WeekPicker({ data, loading, refreshing, weeksAgo, weekName, onWeek, onOpen }: {
  data: DashboardStats; loading: boolean; refreshing: boolean; weeksAgo: number; weekName: string;
  onWeek: (weeksAgo: number) => void; onOpen?: (id: string) => void;
}) {
  const todayIndex = data.days.findIndex((day) => day.date === data.today);
  // Start on today, or the latest earlier day that had files.
  const initial = (() => {
    const last = todayIndex < 0 ? data.days.length - 1 : todayIndex;
    for (let i = last; i >= 0; i -= 1) if (data.days[i].new_files > 0) return i;
    return Math.max(0, last);
  })();
  // The picked day belongs to one week; a different week starts again from its own default day.
  const [picked, setPicked] = useState<{ week: string; index: number }>();
  const index = picked?.week === data.week_start ? picked.index : initial;
  const day = data.days[index];
  const files = day ? data.new_files.filter((file) => dayKey(file.published_at, data.timezone) === day.date) : [];
  const unlisted = Math.max(0, (day?.new_files ?? 0) - files.length);
  const label = day && data.today
    ? new Date(`${day.date}T00:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })
    : "";

  return (
    <section className={styles.timeline} style={{ ["--i" as string]: 1 }} aria-labelledby="week-title" aria-busy={refreshing}>
      <header className={styles.timelineHead}>
        <h2 id="week-title">{weeksAgo ? weekName : "New this week"}</h2>
        <span className={styles.weekNav}>
          <button type="button" className={styles.weekArrow} data-dir="older" aria-label="Show the week before"
            disabled={loading || weeksAgo >= maxWeeksAgo} onClick={() => onWeek(weeksAgo + 1)}>
            <Icon name="arrow" size={14} />
          </button>
          <button type="button" className={styles.weekArrow} aria-label="Show the week after"
            disabled={loading || weeksAgo <= 0} onClick={() => onWeek(weeksAgo - 1)}>
            <Icon name="arrow" size={14} />
          </button>
        </span>
      </header>
      <div className={styles.days} role="tablist" aria-label={weeksAgo ? `Day of the ${weekName.charAt(0).toLowerCase()}${weekName.slice(1)}` : "Day of this week"}>
        {data.days.map((d, i) => {
          const future = todayIndex >= 0 && i > todayIndex;
          return (
            <button key={d.date} type="button" role="tab" className={styles.day}
              aria-selected={i === index} data-today={i === todayIndex} disabled={future || loading}
              onClick={() => setPicked({ week: data.week_start, index: i })}>
              <span className={styles.dayName}>{dayNames[i]}</span>
              <span className={styles.dayCount}>{future ? "" : d.new_files}</span>
            </button>
          );
        })}
      </div>
      <div className={styles.dayPanel} role="tabpanel" aria-label={label} key={index}>
        <p className={styles.dayLabel}>{loading ? "Loading this week" : label}</p>
        {files.length ? (
          <ol className={styles.lines}>
            {files.map((file, i) => (
              <li key={file.resource_id} style={{ ["--i" as string]: i }}>
                <button type="button" className={styles.line} disabled={!onOpen} onClick={() => onOpen?.(file.resource_id)}>
                  <span className={styles.lineTime}>{clock(file.published_at, data.timezone)}</span>
                  <span className={styles.lineCode}>{courseShort({ code: file.course_code })}</span>
                  <span className={styles.lineTitle}>
                    {file.title}
                    {file.resource_type_name ? <em>{file.resource_type_name}</em> : null}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        ) : !loading ? (
          <p className={styles.dayEmpty}>
            {day?.new_files ? "" : "Nothing new in your courses on this day."}
          </p>
        ) : null}
        {unlisted > 0 && !loading ? (
          <Link className={styles.more} href="/browse?sort=newest">
            {files.length ? `${unlisted} more` : `${unlisted} new ${unlisted === 1 ? "file" : "files"}`} in Browse
          </Link>
        ) : null}
        {!loading && !data.followed_courses ? <Link className={styles.more} href="/browse">Find courses to follow</Link> : null}
      </div>
    </section>
  );
}

const empty: DashboardStats = {
  timezone: "", week_start: "", today: "",
  days: dayNames.map((_, i) => ({ date: String(i), new_files: 0, downloads: 0, bookmarks: 0, actions: 0 })),
  previous_week: { new_files: 0, downloads: 0, bookmarks: 0, actions: 0 },
  new_files_by_hour: Array.from({ length: 7 }, () => Array<number>(24).fill(0)),
  new_files: [],
  uploads: { published: 0, in_review: 0, changes_requested: 0, total: 0 },
  followed_courses: 0,
  streak_days: 0,
  weeks_ago: 0,
};

export function Dashboard() {
  const [profile, setProfile] = useState<Profile>();
  // stats is the week on screen; current is the latest week, which the banner and streak strip always show.
  const [stats, setStats] = useState<DashboardStats>();
  const [current, setCurrent] = useState<DashboardStats>();
  const [weeksAgo, setWeeksAgo] = useState(0);
  const [shownWeeksAgo, setShownWeeksAgo] = useState(0);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    api.profile(controller.signal).then(setProfile).catch(() => undefined);
    return () => controller.abort();
  }, []);

  // Changing week refetches only the stats; the previous week stays on screen, dimmed, until it arrives.
  useEffect(() => {
    const controller = new AbortController();
    const show = (next: DashboardStats, ok: boolean) => {
      setStats(next);
      setShownWeeksAgo(weeksAgo);
      setFailed(!ok);
      if (ok && weeksAgo === 0) setCurrent(next);
    };
    api.dashboardStats(controller.signal, weeksAgo).then((next) => show(next, true)).catch(() => {
      if (controller.signal.aborted) return;
      // Local dev API may run older code without this endpoint: show the sample week there (any week).
      if (process.env.NODE_ENV === "development") { show(sampleStats(), true); return; }
      show(empty, false);
    });
    return () => controller.abort();
  }, [weeksAgo]);

  const data = stats ?? empty;
  const loading = !stats;
  const refreshing = !loading && shownWeeksAgo !== weeksAgo;
  const thisWeek = current ?? empty;
  const baseWeek = current?.week_start || (shownWeeksAgo === 0 ? data.week_start : "");
  const range = weekLabel(baseWeek ? weeksBefore(baseWeek, weeksAgo) : "", weeksAgo);
  const firstName = profile?.display_name?.split(/\s+/)[0];
  const downloads = data.days.reduce((sum, day) => sum + day.downloads, 0);
  const newThisWeek = thisWeek.days.reduce((sum, day) => sum + day.new_files, 0);
  const todayIndex = data.days.findIndex((day) => day.date === data.today);
  const activeDays = thisWeek.days.map((day) => day.actions > 0);

  return (
    <div className={styles.page} data-loading={loading} data-refreshing={refreshing}>
      <div className={styles.top}>
        <section className={styles.banner} style={{ ["--i" as string]: 0 }} aria-labelledby="dash-title">
          <Image src={campusPhoto} alt="" fill priority placeholder="blur" sizes="(min-width: 1100px) 66vw, 100vw"
            className={styles.bannerPhoto} />
          <div className={styles.bannerShade} />
          <div className={styles.bannerText}>
            <span className={styles.kicker}>{greeting()}</span>
            <h1 id="dash-title" className={styles.bannerTitle}>
              {firstName ? <>Welcome back,<br />{firstName}</> : <>Welcome back</>}
            </h1>
            <p className={styles.bannerLead}>
              {data.followed_courses
                ? `You follow ${data.followed_courses} ${data.followed_courses === 1 ? "course" : "courses"}. New files land here first.`
                : "Follow your courses to see new files here first."}
            </p>
            <Link className={styles.whiteButton} href="/browse">Browse your courses <Icon name="arrow" size={16} /></Link>
          </div>
          <span className={styles.glassTile} aria-hidden="true"><Icon name="book" size={30} /></span>
          <div className={styles.glassCard}>
            <span className={styles.glassNumber}><CountUp value={newThisWeek} /></span>
            <span className={styles.glassText}>new {newThisWeek === 1 ? "file" : "files"} in your courses this week</span>
          </div>
        </section>

        <WeekPicker data={data} loading={loading} refreshing={refreshing} weeksAgo={weeksAgo} weekName={range}
          onWeek={setWeeksAgo} onOpen={setSelected} />
      </div>

      {failed ? <p className={styles.notice} role="status">Weekly stats are not available right now. Showing an empty week.</p> : null}

      <div className={styles.rowA}>
        <Card icon="file" title="Downloads" sub="Files you opened or saved" index={2} range={range}>
          <div className={styles.big}>
            <span className={styles.bigNumber}><CountUp value={downloads} /></span>
            <span className={styles.delta} data-up={downloads >= data.previous_week.downloads}>
              {change(downloads, data.previous_week.downloads, shownWeeksAgo > 0)}
            </span>
          </div>
          <AreaChart values={data.days.map((day) => day.downloads + day.bookmarks)} />
        </Card>
        <Card icon="layers" title="Activity" sub="New files and your actions per day" index={3} range={range}>
          <ActivityChart days={data.days} todayIndex={todayIndex} />
        </Card>
      </div>

      <div className={styles.rowB}>
        <Card icon="clock" title="New files map" sub="When files appear in your courses" index={4} range={range}>
          <DotMap grid={data.new_files_by_hour} />
        </Card>
        <Card icon="check" title="Your uploads" sub={`${data.uploads.total} submitted`} index={5}>
          <div className={styles.rings}>
            <Ring value={data.uploads.published} total={data.uploads.total} label="Published" tone="good" />
            <Ring value={data.uploads.in_review} total={data.uploads.total} label="In review" tone="neutral" />
            <Ring value={data.uploads.changes_requested} total={data.uploads.total} label="Changes asked" tone="bad" />
          </div>
        </Card>
      </div>

      <section className={styles.strip} style={{ ["--i" as string]: 6 }} aria-label="Streak">
        <span className={styles.trophy}><Icon name="star" size={20} /></span>
        <span className={styles.stripText}>
          <b>{data.streak_days > 0 ? `You're on a ${data.streak_days}-day streak!` : "Start a streak today"}</b>
          <em>Downloads, saves, helpful votes and uploads all count.</em>
        </span>
        <ol className={styles.week} aria-label="Active days this week">
          {dayNames.map((name, i) => (
            <li key={name} data-on={activeDays[i]}>
              <Icon name="star" size={16} />
              <span>{name}</span>
            </li>
          ))}
        </ol>
        <IfAllowed area="upload" action="edit"><Link className={styles.blackButton} href="/contribute">Upload material <Icon name="arrow" size={16} /></Link></IfAllowed>
      </section>
      {selected ? <ResourceDetailDrawer id={selected} onClose={() => setSelected(undefined)} /> : null}
    </div>
  );
}
