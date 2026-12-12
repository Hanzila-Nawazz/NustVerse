import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicProfilePage } from "@/components/student/PublicProfilePage";
import { Protected } from "@/lib/session";

export const metadata: Metadata = { title: "Student profile", robots: { index: false } };

export default async function PublicProfileRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) notFound();
  return <Protected next={`/users/${id}`}><PublicProfilePage key={id} id={id} /></Protected>;
}
