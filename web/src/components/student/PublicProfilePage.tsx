"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { ResourceDetailDrawer } from "@/components/browse/ResourceDetailDrawer";
import { Badge } from "@/components/ui/Badge";
import { api, errorMessage } from "@/lib/api";
import type { Page, PublicProfile, Upload } from "@/lib/api-types";
import { formatDate } from "@/lib/archive";
import formStyles from "@/components/ui/form.module.css";
import { Skeleton } from "@/components/ui/Skeleton";
import { Avatar } from "@/components/ui/Avatar";
import listStyles from "@/components/profile/ProfileTabs.module.css";
import { StudentPager } from "./StudentPager";
import styles from "./StudentPage.module.css";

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
  return (
    <>
      <PageHeader eyebrow="Student profile" title={profile?.display_name ?? "Student profile"}
        lead={[profile?.programme_name, profile?.school_abbreviation, profile?.campus_code].filter(Boolean).join(" / ")}
        actions={profile ? <Avatar name={profile.display_name} src={profile.avatar_url} size="lg" /> : undefined} />
      <div className={`container ${styles.body}`}>
        {!profile ? (failure ? <p role="alert" className={formStyles.error}>{failure}</p>
          : <Skeleton label="Loading profile…" variant="list" count={3} />) : (
          <>
            <div className={`${formStyles.actions} reveal`}>
              {profile.admission_year ? <Badge>Batch {profile.admission_year}</Badge> : null}
              {profile.year_tag ? <Badge>{profile.year_tag}</Badge> : null}
              {profile.section ? <Badge>Section {profile.section}</Badge> : null}
              {profile.residence ? <Badge>{profile.residence === "hostellite" ? "Hostellite" : "Day scholar"}</Badge> : null}
              <Badge tone="blue">{profile.published_resource_count} published</Badge>
              <Badge tone="blue">{profile.helpful_vote_total} helpful votes</Badge>
            </div>
            <section className={listStyles.section} aria-labelledby="published-title">
              <div className={listStyles.head}><h2 id="published-title">Published resources</h2></div>
              <div className={listStyles.panel}>
                {!active ? <Skeleton label="Loading published resources…" variant="list" count={3} /> : null}
                {active?.error ? <p className={formStyles.error} role="alert">{active.error}</p> : null}
                {active?.result?.items.length === 0 ? <p className={listStyles.empty}>No published resources on this page.</p> : null}
                {active?.result?.items.length ? <ul className={listStyles.list}>
                  {active.result.items.map((item) => <li key={item.id} className={listStyles.item}>
                    <p className={listStyles.meta}>{item.course_code} / {item.resource_type_name}</p>
                    <h3 className={listStyles.itemTitle}>
                      <button type="button" className={listStyles.titleButton} aria-haspopup="dialog"
                        onClick={() => setSelected(item.id)}>{item.title}</button>
                    </h3>
                    <p className={listStyles.byline}>{item.course_title} / {formatDate(item.published_at ?? item.updated_at)}</p>
                  </li>)}
                </ul> : null}
                {active?.result ? <StudentPager page={page} more={active.result.pagination.has_more}
                  onPage={setPage} label="Published resource pages" /> : null}
              </div>
            </section>
          </>
        )}
      </div>
      {selected ? <ResourceDetailDrawer id={selected} onClose={() => setSelected(undefined)} /> : null}
    </>
  );
}
