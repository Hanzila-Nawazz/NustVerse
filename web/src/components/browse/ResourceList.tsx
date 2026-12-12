"use client";

import { useState } from "react";
import type { Option, School, SearchResult } from "@/lib/api-types";
import { ResourceCard } from "./ResourceCard";
import { ResourceDetailDrawer } from "./ResourceDetailDrawer";
import styles from "./ResourceList.module.css";

type ResourceListProps = {
  resources: SearchResult[];
  schools?: School[];
  headingLevel?: 2 | 4;
  campuses?: Option[];
  onResourceHidden?: () => void;
};

export function ResourceList({ resources, schools = [], campuses = [], onResourceHidden, headingLevel }: ResourceListProps) {
  const [selected, setSelected] = useState<{ id: string; campus?: string; download?: boolean } | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const campusFor = (schoolId: string) =>
    campuses.find((campus) => campus.id === schools.find((school) => school.id === schoolId)?.campus_id)?.name;
  const visible = resources.filter((resource) => !hidden.includes(resource.id));

  return (
    <>
      {visible.length ? <div className={`${styles.list} ${headingLevel === 4 ? styles.compact : ""} stagger`}>
        {visible.map((resource) => (
          <ResourceCard
            key={resource.id}
            resource={resource}
            headingLevel={headingLevel}
            campus={campusFor(resource.school_id)}
            onOpen={(download) => setSelected({ id: resource.id, campus: campusFor(resource.school_id), download })}
          />
        ))}
      </div> : null}
      {selected ? (
        <ResourceDetailDrawer
          id={selected.id}
          campus={selected.campus}
          focusDownload={selected.download}
          onClose={() => setSelected(null)}
          onHidden={(id) => {
            setHidden((items) => [...items, id]);
            onResourceHidden?.();
          }}
        />
      ) : null}
    </>
  );
}
