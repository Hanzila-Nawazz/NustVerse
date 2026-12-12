import type { Metadata } from "next";
import { ReviewHome } from "@/components/staff/Review";

export const metadata: Metadata = { title: "Review" };
export default function ReviewPage() { return <ReviewHome section="queue" />; }
