import type { Metadata } from "next";
import { ContributeForm } from "@/components/contribute/ContributeForm";
import { UploadGate } from "@/components/contribute/UploadGate";
import { Protected } from "@/lib/session";

export const metadata: Metadata = {
  title: "Upload material",
  description:
    "Submit past papers, lab manuals, notes, and lecture slides for NUST courses. Every upload is scanned and reviewed before publication.",
  alternates: { canonical: "/contribute" },
  robots: { index: false },
};

export default async function ContributePage({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const { edit } = await searchParams;
  const editId = edit && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(edit) ? edit : undefined;
  const next = editId ? `/contribute?edit=${editId}` : "/contribute";
  return <Protected next={next} reason="upload"><UploadGate><ContributeForm key={next} editId={editId} /></UploadGate></Protected>;
}
