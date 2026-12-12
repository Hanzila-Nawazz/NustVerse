import type { Metadata } from "next";
import { BrowseResults } from "@/components/browse/BrowseResults";
import { Protected } from "@/lib/session";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const metadata: Metadata = {
  title: "Browse courses",
  description:
    "Browse past papers, lab manuals, notes, and lecture slides by NUST campus, school, course code, and term.",
  alternates: { canonical: "/browse" },
  robots: { index: false },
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
    <Protected next={`/browse${suffix}`}>
      <BrowseResults query={params.toString()} />
    </Protected>
  );
}
