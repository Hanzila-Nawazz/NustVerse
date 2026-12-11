import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { BrowseResults } from "@/components/browse/BrowseResults";
import { Protected } from "@/lib/session";
import styles from "./browse.module.css";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const metadata: Metadata = {
  title: "Browse courses",
  description:
    "Browse past papers, lab manuals, notes, and lecture slides by NUST campus, school, course code, and term.",
  alternates: { canonical: "/browse" },
};

export default async function BrowsePage({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(raw)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first) params.set(name, first);
  }
  const suffix = params.size ? `?${params}` : "";
  return (
    <main id="main">
      <PageHeader
        eyebrow="Archive"
        title="Browse the NUST course archive."
        lead="Filter by campus, school, course, and term. Every file stays tied to the offering it was used in."
      />
      <div className={styles.sponsor}>
        <div className={`container ${styles.sponsorInner}`}>
          <span className={styles.sponsorLabel}>Archive support</span>
          <p>Course archive supported by SEECS Department.</p>
        </div>
      </div>
      <Protected next={`/browse${suffix}`}>
        <BrowseResults query={params.toString()} />
      </Protected>
    </main>
  );
}
