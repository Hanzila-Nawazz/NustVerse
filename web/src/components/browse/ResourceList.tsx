"use client";

import { useState } from "react";
import type { Option, School, SearchResult } from "@/lib/api-types";
import { surface } from "@/components/surface/Surface";
import { ResourceCard } from "./ResourceCard";
import { ResourceDetailDrawer } from "./ResourceDetailDrawer";

type ResourceListProps = {
  resources: SearchResult[];
  schools?: School[];
  headingLevel?: 2 | 4;
  campuses?: Option[];
  /** Rows sit under one course: hide the course code and school. */
  inCourse?: boolean;
  onResourceHidden?: () => void;
};

export function ResourceList({ resources, schools = [], campuses = [], onResourceHidden, headingLevel, inCourse }: ResourceListProps) {
  const [selected, setSelected] = useState<{ id: string; campus?: string; download?: boolean } | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const campusFor = (schoolId: string) =>
    campuses.find((campus) => campus.id === schools.find((school) => school.id === schoolId)?.campus_id)?.name;
  const visible = resources.filter((resource) => !hidden.includes(resource.id));

  return (
    <>
      {visible.length ? <ul className={surface.rows}>
        {visible.map((resource, index) => (
          <li key={resource.id} style={{ ["--i" as string]: index }}>
            <ResourceCard
              resource={resource}
              headingLevel={headingLevel}
              inCourse={inCourse}
              campus={campusFor(resource.school_id)}
              onOpen={(download) => setSelected({ id: resource.id, campus: campusFor(resource.school_id), download })}
            />
          </li>
        ))}
      </ul> : null}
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
