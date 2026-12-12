import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Admin } from "@/components/staff/Admin";
import { adminSections } from "@/components/staff/adminSections";

export const metadata: Metadata = { title: "Administration", robots: { index: false, follow: false } };
export default async function AdminPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const match = adminSections.find((item) => item.key === section);
  if (!match) notFound();
  return <Admin section={match.key} />;
}
