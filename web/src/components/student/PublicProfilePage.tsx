"use client";

import { useEffect, useState } from "react";
import { ResourceDetailDrawer } from "@/components/browse/ResourceDetailDrawer";
import { api, errorMessage } from "@/lib/api";
import { courseShort } from "@/lib/courseLabel";
import type { Page, PublicProfile, Upload } from "@/lib/api-types";
import { formatDate } from "@/lib/archive";
import formStyles from "@/components/ui/form.module.css";
import { Skeleton } from "@/components/ui/Skeleton";
import { Avatar } from "@/components/ui/Avatar";
import { Card, cardStyles } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { StudentPager } from "./StudentPager";
import styles from "./PublicProfile.module.css";

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

export function PublicProfilePage({ id }: { id: string }) {
  const [profile, setProfile] = useState<PublicProfile>();
  const [failure, setFailure] = useState("");
  const [page, setPage] = useState(1);
  const [uploads, setUploads] = useState<{ page: number; result?: Page<Upload>; error?: string }>();
  const [selected, setSelected] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    api.publicProfile(id, controller.signal).then(setProfile).catch((error) => {
      if (!controller.signal.aborted) setFailure(errorMessage(error));
    });
    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    const controller = new AbortController();
    api.publicResources(id, page, controller.signal).then((result) => {
      if (!controller.signal.aborted) setUploads({ page, result });
    }).catch((error) => {
      if (!controller.signal.aborted) setUploads({ page, error: errorMessage(error) });
    });
    return () => controller.abort();
  }, [id, page]);

  const active = uploads?.page === page ? uploads : undefined;
  const academic = profile ? [profile.programme_name, profile.school_abbreviation, profile.campus_code].filter(Boolean) : [];
  const personal = profile ? [
    profile.admission_year ? `Batch ${profile.admission_year}` : undefined,
    profile.year_tag,
    profile.section ? `Section ${profile.section}` : undefined,
    profile.residence ? (profile.residence === "hostellite" ? "Hostellite" : "Day scholar") : undefined,
  ].filter(Boolean) : [];

  return (
    <div className={cardStyles.page}>
      {!profile ? (failure ? <p role="alert" className={formStyles.error} data-explain="public.error">{failure}</p>
        : <Skeleton label="Loading profile…" variant="lines" count={3} />) : (
        <div className={styles.layout}>
          <div className={styles.side}>
          <section className={styles.identity} data-explain="public.identity" aria-labelledby="public-name">
            <Avatar name={profile.display_name} src={profile.avatar_url} size="lg" className={styles.avatar} explain="public.avatar" />
            <div className={styles.who}>
              <h1 id="public-name" className={styles.name} data-explain="public.name">{profile.display_name}</h1>
              {academic.length ? <p className={styles.line} data-explain="public.academic">{academic.join(" · ")}</p> : null}
              {personal.length ? <p className={styles.muted} data-explain="public.personal">{personal.join(" · ")}</p> : null}
            </div>
            <dl className={styles.stats}>
              <div data-explain="public.published"><dt>Published</dt><dd>{profile.published_resource_count}</dd></div>
              <div data-explain="public.helpful"><dt>Helpful votes</dt><dd>{profile.helpful_vote_total}</dd></div>
            </dl>
          </section>
          </div>

          <Card icon="file" title="Published resources" titleId="published-title" index={1} explain="public.resources"
            sub={plural(profile.published_resource_count, "file shared with the archive", "files shared with the archive")}>
            {!active ? <Skeleton label="Loading published resources…" variant="list" count={3} /> : null}
            {active?.error ? <p className={formStyles.error} data-explain="public.error" role="alert">{active.error}</p> : null}
            {active?.result?.items.length === 0 ? <p className={cardStyles.empty} data-explain="public.empty">No published resources on this page.</p> : null}
            {active?.result?.items.length ? (
              <ul className={cardStyles.rows}>
                {active.result.items.map((item, index) => (
                  <li key={item.id} className={styles.rise} style={{ ["--i" as string]: index }}>
                    <button type="button" className={styles.row} data-explain="public.row" aria-haspopup="dialog" onClick={() => setSelected(item.id)}>
                      <span className={styles.code}>{courseShort({ code: item.course_code, title: item.course_title })}</span>
                      <span className={styles.rowText}>
                        <span className={styles.rowTitle}>{item.title}</span>
                        <span className={styles.rowSub}>
                          {[item.resource_type_name, item.course_title].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <time className={styles.date} data-explain="public.date" dateTime={item.published_at ?? item.updated_at}>
                        {formatDate(item.published_at ?? item.updated_at)}
                      </time>
                      <Icon name="arrow" size={16} className={styles.arrow} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {active?.result ? <div className={styles.pager}>
              <StudentPager page={page} more={active.result.pagination.has_more}
                onPage={setPage} label="Published resource pages" />
            </div> : null}
          </Card>
        </div>
      )}
      {selected ? <ResourceDetailDrawer id={selected} onClose={() => setSelected(undefined)} /> : null}
    </div>
  );
}
