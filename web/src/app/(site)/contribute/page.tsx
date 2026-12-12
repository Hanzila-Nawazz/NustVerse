import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { ContributeForm } from "@/components/contribute/ContributeForm";
import { Protected } from "@/lib/session";
import styles from "./contribute.module.css";

export const metadata: Metadata = {
  title: "Upload material",
  description:
    "Submit past papers, lab manuals, notes, and lecture slides for NUST courses. Every upload is scanned and reviewed before publication.",
  alternates: { canonical: "/contribute" },
};

export default async function ContributePage({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const { edit } = await searchParams;
  const editId = edit && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(edit) ? edit : undefined;
  const next = editId ? `/contribute?edit=${editId}` : "/contribute";
  return (
    <>
      <PageHeader
        width="narrow"
        eyebrow="Contribute"
        title="Upload material for the next batch."
        lead="Add a past paper, lab manual, or set of slides. Every submission is scanned and reviewed before it appears in the archive."
      />

      <div className={`container ${styles.body}`}>
        <div className={styles.inner}>
          <Protected next={next} reason="upload"><ContributeForm key={next} editId={editId} /></Protected>
        </div>
      </div>
    </>
  );
}
