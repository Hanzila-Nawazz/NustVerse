"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ResourceDetailDrawer } from "@/components/browse/ResourceDetailDrawer";
import { CountUp } from "@/components/motion/CountUp";
import { tilt } from "@/components/motion/tilt";
import { Avatar } from "@/components/ui/Avatar";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { FileBadge } from "@/components/ui/FileBadge";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import formStyles from "@/components/ui/form.module.css";
import { api, errorMessage } from "@/lib/api";
import type { Bookmark, CourseFollow, Page, Profile, Quota, SearchResult, Upload } from "@/lib/api-types";
import { formatDate, statusLabels, termLabel } from "@/lib/archive";
import { hueStyle } from "@/lib/school";
import { QuotaRing } from "./QuotaRing";
import styles from "./Dashboard.module.css";

type MeProfile = Profile & {
  programme_name?: string; school_abbreviation?: string; school_name?: string;
  campus_name?: string; year_tag?: string;
};

type Section<T> = { items: T[]; more: boolean; error?: string };

const statusTone: Partial<Record<Upload["status"], BadgeTone>> = {
  published: "success",
  pending_review: "warning",
  processing: "blue",
  changes_requested: "warning",
  rejected: "danger",
  check_failed: "danger",
};

function settle<T>(promise: Promise<Page<T>>): Promise<Section<T>> {
  return promise.then(
    (page) => ({ items: page.items, more: page.pagination.has_more }),
    (error: unknown) => ({ items: [], more: false, error: errorMessage(error) }),
  );
}

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

/** Newest published uploads in the courses you follow (or across the archive). */
async function recentUploads(follows: CourseFollow[], signal: AbortSignal): Promise<Section<SearchResult>> {
  const courses = follows.slice(0, 4);
  const pages = courses.length
    ? await Promise.all(courses.map((course) => api.search({ course_id: course.course_id, sort: "newest", page: 1 }, signal)))
    : [await api.search({ sort: "newest", page: 1 }, signal)];
  const seen = new Set<string>();
  const items = pages.flatMap((page) => page.items)
    .filter((item) => !seen.has(item.id) && seen.add(item.id))
    .sort((a, b) => b.published_at.localeCompare(a.published_at))
    .slice(0, 6);
  return { items, more: pages.some((page) => page.pagination.has_more) };
}

export function Dashboard() {
  const [profile, setProfile] = useState<MeProfile>();
  const [follows, setFollows] = useState<Section<CourseFollow>>();
  const [bookmarks, setBookmarks] = useState<Section<Bookmark>>();
  const [uploads, setUploads] = useState<Section<Upload>>();
  const [recent, setRecent] = useState<Section<SearchResult>>();
  const [quota, setQuota] = useState<Quota | null>();
  const [selected, setSelected] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.profile(signal).then((value) => setProfile(value as MeProfile)).catch(() => undefined);
    settle(api.bookmarks(1, signal)).then(setBookmarks);
    settle(api.uploads(1, signal)).then(setUploads);
    api.quota(signal).then(setQuota).catch(() => setQuota(null));
    settle(api.courseFollows(1, signal)).then((section) => {
      if (signal.aborted) return;
      setFollows(section);
      recentUploads(section.items, signal).then(setRecent).catch((error: unknown) => {
        if (!signal.aborted) setRecent({ items: [], more: false, error: errorMessage(error) });
      });
    });
    return () => controller.abort();
  }, []);

  const firstName = profile?.display_name?.split(/\s+/)[0];
  const published = uploads?.items.filter((item) => item.status === "published").length ?? 0;
  const followed = follows?.items ?? [];

  return (
    <div className={styles.page}>
      <section className={`${styles.hello} reveal`} aria-labelledby="dashboard-title">
        <Avatar name={profile?.display_name} email={profile?.email} src={profile?.avatar_url} size="xl" />
        <div className={styles.helloText}>
          <h1 id="dashboard-title" className={styles.title}>
            {profile ? `${greeting()}, ${firstName}` : "Your dashboard"}
          </h1>
          <p className={styles.helloMeta}>
            {profile?.school_abbreviation ? (
              <span className={`${styles.schoolChip} hue`} style={hueStyle(profile.school_abbreviation)}>
                {profile.school_abbreviation}
              </span>
            ) : null}
            {[profile?.programme_name, profile?.year_tag ? `Batch ${profile.year_tag}` : undefined, profile?.campus_name]
              .filter(Boolean).join(" · ") || (profile ? "Add your programme on your profile." : " ")}
          </p>
        </div>
        <div className={styles.helloActions}>
          <Link href="/contribute" className={`${formStyles.button} ${formStyles.primary}`}>
            <Icon name="upload" size={18} /> Upload material
          </Link>
          <Link href="/browse" className={`${formStyles.button} ${formStyles.secondary}`}>
            <Icon name="search" size={18} /> Browse
          </Link>
        </div>
      </section>

      <ul className={styles.stats} aria-label="Your numbers" data-reveal-group>
        <li className={styles.stat} data-reveal>
          <span className={`${styles.statIcon} ${styles.iconBlue}`}><Icon name="book" /></span>
          <span className={styles.statValue}>
            {follows ? <><CountUp value={followed.length} />{follows.more ? "+" : ""}</> : "-"}
          </span>
          <span className={styles.statLabel}>Courses followed</span>
        </li>
        <li className={styles.stat} data-reveal>
          <span className={`${styles.statIcon} ${styles.iconPink}`}><Icon name="bookmark" /></span>
          <span className={styles.statValue}>
            {bookmarks ? <><CountUp value={bookmarks.items.length} />{bookmarks.more ? "+" : ""}</> : "-"}
          </span>
          <span className={styles.statLabel}>Bookmarks</span>
        </li>
        <li className={styles.stat} data-reveal>
          <span className={`${styles.statIcon} ${styles.iconGreen}`}><Icon name="check" /></span>
          <span className={styles.statValue}>{uploads ? <CountUp value={published} /> : "-"}</span>
          <span className={styles.statLabel}>Uploads published</span>
        </li>
        <li className={`${styles.stat} ${styles.quota}`} data-reveal>
          {quota ? <QuotaRing used={quota.used_today} limit={quota.daily_limit} /> : <span className={styles.ringPlaceholder} />}
          <span className={styles.quotaText}>
            <span className={styles.statLabel}>Uploads today</span>
            <span className={styles.quotaLine}>
              {quota ? `${quota.remaining_today} left of ${quota.daily_limit}` : quota === null ? "Not available" : "Loading…"}
            </span>
          </span>
        </li>
      </ul>

      <section className={styles.block} aria-labelledby="courses-title">
        <div className={styles.blockHead}>
          <h2 id="courses-title" className={styles.blockTitle}>My courses</h2>
          <Link href="/browse" className={styles.more}>Find courses <Icon name="arrow" size={16} /></Link>
        </div>
        {!follows ? <Skeleton label="Loading your courses…" variant="cards" count={3} /> : null}
        {follows?.error ? <p className={formStyles.error} role="alert">{follows.error}</p> : null}
        {follows && !follows.error && !followed.length ? (
          <div className={styles.empty}>
            <Icon name="star" size={28} />
            <p>Follow a course from its page and it shows up here, with its newest uploads.</p>
          </div>
        ) : null}
        {followed.length ? (
          <ul className={styles.courses} data-reveal-group>
            {followed.slice(0, 8).map((course) => (
              <li key={course.course_id} data-reveal>
                <Link href={`/courses/${course.course_id}`} className={`${styles.course} hue`}
                  style={hueStyle(course.school_abbreviation)} {...tilt}>
                  <span className={styles.courseSchool}>{course.school_abbreviation}</span>
                  <span className={styles.courseCode}>{course.course_code}</span>
                  <span className={styles.courseTitle}>{course.course_title}</span>
                  <span className={styles.courseSince}>Following since {formatDate(course.followed_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className={styles.block} aria-labelledby="recent-title">
        <div className={styles.blockHead}>
          <h2 id="recent-title" className={styles.blockTitle}>
            {followed.length ? "New in my courses" : "New in the archive"}
          </h2>
          <Link href="/browse?sort=newest" className={styles.more}>See all <Icon name="arrow" size={16} /></Link>
        </div>
        {!recent && !follows?.error ? <Skeleton label="Loading recent uploads…" variant="cards" count={3} /> : null}
        {recent?.error ? <p className={formStyles.error} role="alert">{recent.error}</p> : null}
        {recent && !recent.error && !recent.items.length ? (
          <div className={styles.empty}><Icon name="clock" size={28} /><p>Nothing new yet in these courses.</p></div>
        ) : null}
        {recent?.items.length ? (
          <ul className={styles.files} data-reveal-group>
            {recent.items.map((item) => (
              <li key={item.id} className={`${styles.file} hue`} style={hueStyle(item.school_abbreviation)} data-reveal {...tilt}>
                <FileBadge format={item.content_kind === "link" ? "link" : item.file_formats[0] ?? "pdf"} />
                <div className={styles.fileBody}>
                  <span className={styles.fileCode}>{item.course_code} · {item.resource_type_name}</span>
                  <h3 className={styles.fileTitle}>
                    <button type="button" className={styles.fileButton} aria-haspopup="dialog"
                      onClick={() => setSelected(item.id)}>{item.title}</button>
                  </h3>
                  <span className={styles.fileMeta}>{termLabel(item.term_season, item.term_year)} · {formatDate(item.published_at)}</span>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <div className={styles.split}>
        <section className={styles.block} aria-labelledby="bookmarks-title">
          <div className={styles.blockHead}>
            <h2 id="bookmarks-title" className={styles.blockTitle}>Bookmarks</h2>
            <Link href="/profile#library" className={styles.more}>All bookmarks <Icon name="arrow" size={16} /></Link>
          </div>
          {!bookmarks ? <Skeleton label="Loading bookmarks…" variant="list" count={3} /> : null}
          {bookmarks?.error ? <p className={formStyles.error} role="alert">{bookmarks.error}</p> : null}
          {bookmarks && !bookmarks.error && !bookmarks.items.length ? (
            <div className={styles.empty}><Icon name="bookmark" size={28} /><p>Save a file with its bookmark button to keep it here.</p></div>
          ) : null}
          {bookmarks?.items.length ? (
            <ul className={styles.rows}>
              {bookmarks.items.slice(0, 5).map((item) => (
                <li key={item.resource_id} className={styles.row}>
                  <FileBadge format={item.content_kind === "link" ? "link" : "pdf"} size="sm" />
                  <div className={styles.rowBody}>
                    <button type="button" className={styles.rowButton} aria-haspopup="dialog"
                      onClick={() => setSelected(item.resource_id)}>{item.title}</button>
                    <span className={styles.rowMeta}>{item.course_code} · {item.resource_type_name}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <section className={styles.block} aria-labelledby="uploads-title">
          <div className={styles.blockHead}>
            <h2 id="uploads-title" className={styles.blockTitle}>My uploads</h2>
            <Link href="/contribute" className={styles.more}>Upload <Icon name="arrow" size={16} /></Link>
          </div>
          {!uploads ? <Skeleton label="Loading your uploads…" variant="list" count={3} /> : null}
          {uploads?.error ? <p className={formStyles.error} role="alert">{uploads.error}</p> : null}
          {uploads && !uploads.error && !uploads.items.length ? (
            <div className={styles.empty}><Icon name="upload" size={28} /><p>Your uploads and their review status show up here.</p></div>
          ) : null}
          {uploads?.items.length ? (
            <ul className={styles.rows}>
              {uploads.items.slice(0, 5).map((item) => (
                <li key={item.id} className={styles.row}>
                  <span className={`${styles.dot} ${styles[`dot_${statusTone[item.status] ?? "neutral"}`]}`} aria-hidden="true" />
                  <div className={styles.rowBody}>
                    <span className={styles.rowTitle}>{item.title || "Untitled upload"}</span>
                    <span className={styles.rowMeta}>{[item.course_code, formatDate(item.updated_at)].filter(Boolean).join(" · ")}</span>
                  </div>
                  <Badge tone={statusTone[item.status] ?? "neutral"}>{statusLabels[item.status]}</Badge>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>

      {selected ? <ResourceDetailDrawer id={selected} onClose={() => setSelected(undefined)} /> : null}
    </div>
  );
}
