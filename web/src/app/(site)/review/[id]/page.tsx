import type { Metadata } from "next";
import { ReviewHome, ReviewResource } from "@/components/staff/Review";

export const metadata: Metadata = { title: "Resource review", robots: { index: false, follow: false } };
export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (id === "catalogue" || id === "reports" || id === "accounts") return <ReviewHome section={id} />;
  return <ReviewResource id={id} />;
}
