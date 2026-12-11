"use client";

import { useState } from "react";
import type { Option, School, SearchResult } from "@/lib/api-types";
import { ResourceCard } from "./ResourceCard";
import { ResourceDetailDrawer } from "./ResourceDetailDrawer";
import styles from "./ResourceList.module.css";

type ResourceListProps = {
  resources: SearchResult[];
  schools: School[];
  campuses: Option[];
};

export function ResourceList({ resources, schools, campuses }: ResourceListProps) {
  const [selected, setSelected] = useState<{ id: string; campus?: string; download?: boolean } | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const campusFor = (schoolId: string) =>
    campuses.find((campus) => campus.id === schools.find((school) => school.id === schoolId)?.campus_id)?.name;

  return (
    <>
      <div className={styles.list}>
        {resources.filter((resource) => !hidden.includes(resource.id)).map((resource) => (
          <ResourceCard
            key={resource.id}
            resource={resource}
            campus={campusFor(resource.school_id)}
            onOpen={(download) => setSelected({ id: resource.id, campus: campusFor(resource.school_id), download })}
          />
        ))}
      </div>
      {selected ? (
        <ResourceDetailDrawer
          id={selected.id}
          campus={selected.campus}
          focusDownload={selected.download}
          onClose={() => setSelected(null)}
          onHidden={() => setHidden((items) => [...items, selected.id])}
        />
      ) : null}
    </>
  );
}
