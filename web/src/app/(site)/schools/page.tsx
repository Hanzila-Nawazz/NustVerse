import type { Metadata } from "next";
import { SchoolIndex } from "@/components/landing/SchoolIndex";

export const metadata: Metadata = {
  title: "Schools",
  description: "Every NUST school and campus. Pick a school to see its courses.",
  alternates: { canonical: "/schools" },
};

/** The school list on its own, for the header and footer Schools links. */
export default function SchoolsPage() {
  return <SchoolIndex />;
}
