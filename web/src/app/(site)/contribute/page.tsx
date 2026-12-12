import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { ContributeForm } from "@/components/contribute/ContributeForm";
import { Protected } from "@/lib/session";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_FILES } from "@/lib/validation";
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
        eyebrow="Contribute"
        title="Upload material for the next batch."
        lead="Add a past paper, lab manual, or set of slides. Every submission is scanned and reviewed before it appears in the archive."
      />

      <div className={`container ${styles.body}`}>
        <div className={styles.inner}>
          <Protected next={next} reason="upload"><ContributeForm key={next} editId={editId} /></Protected>
        </div>
        <aside className={`${styles.aside} reveal`} aria-labelledby="upload-tips-title" style={{ ["--i" as string]: 2 }}>
          <h2 id="upload-tips-title">Before you upload</h2>
          <ol className={styles.tips}>
            <li><strong>Pick the offering.</strong> Choose the course, term and instructor the material was used in.</li>
            <li><strong>Check your rights.</strong> Share only material you are allowed to share.</li>
            <li><strong>Use a common format.</strong> PDF, DOCX, PPTX, XLSX, JPG, PNG or ZIP, up to {MAX_UPLOAD_FILES} files of {MAX_UPLOAD_BYTES / 1024 / 1024} MB each, or a link.</li>
            <li><strong>Wait for review.</strong> Files are scanned, checked for duplicates and reviewed by a moderator.</li>
          </ol>
          <p className={styles.asideNote}>Follow each submission from draft to published in your profile under My uploads.</p>
        </aside>
      </div>
    </>
  );
}
