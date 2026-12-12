import type { Metadata } from "next";
import { SchoolIndex } from "@/components/landing/SchoolIndex";

export const metadata: Metadata = {
  title: "NUST schools and campuses",
  description: "Every NUST school and campus, from SEECS to the constituent colleges. Pick a school to find past papers, notes and lab manuals for its courses.",
  alternates: { canonical: "/schools" },
};

/** The school list on its own, for the header and footer Schools links. */
export default function SchoolsPage() {
  return <SchoolIndex />;
}
