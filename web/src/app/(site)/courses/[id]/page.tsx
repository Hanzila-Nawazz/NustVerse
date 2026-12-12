import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CoursePage } from "@/components/student/CoursePage";
import { Protected } from "@/lib/session";

export const metadata: Metadata = { title: "Course", robots: { index: false } };

export default async function CourseRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) notFound();
  return <Protected next={`/courses/${id}`}><CoursePage key={id} id={id} /></Protected>;
}
