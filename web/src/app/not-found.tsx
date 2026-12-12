import type { Metadata } from "next";
import { ErrorScene, PrimaryAction, SecondaryAction } from "@/components/error/ErrorScene";
import { landingTotals } from "@/lib/landingCatalogue";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  const { campuses, schools, courses } = landingTotals;
  return (
    <ErrorScene
      code="404"
      title={<>This page skipped class.</>}
      lead={<>We checked {campuses} campuses, {schools} schools and {courses.toLocaleString("en-GB")} courses.
        No sign of it. It was moved, renamed, or never uploaded in the first place.</>}
      file={{
        name: "The page you were looking for",
        meta: "0 KB · Uploaded by nobody · Fall never",
        status: "Rejected",
        reason: "Does not exist. Not even in the archive.",
      }}
      actions={<>
        <PrimaryAction href="/">Back to home</PrimaryAction>
        <SecondaryAction href="/browse">Browse courses</SecondaryAction>
      </>}
    />
  );
}
