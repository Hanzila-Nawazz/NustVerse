"use client";

import { useState } from "react";
import type { Resource } from "@/lib/archive";
import { ResourceCard } from "./ResourceCard";
import { ResourceDetailDrawer } from "./ResourceDetailDrawer";
import styles from "./ResourceList.module.css";

type ResourceListProps = {
  resources: Resource[];
};

export function ResourceList({ resources }: ResourceListProps) {
  const [selected, setSelected] = useState<Resource | null>(null);

  return (
    <>
      <div className={styles.list}>
        {resources.map((resource) => (
          <ResourceCard
            key={resource.slug}
            resource={resource}
            onOpen={setSelected}
          />
        ))}
      </div>
      {selected ? (
        <ResourceDetailDrawer
          resource={selected}
          onClose={() => setSelected(null)}
        />
      ) : null}
    </>
  );
}
