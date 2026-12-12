import type { Metadata } from "next";
import { Admin } from "@/components/staff/Admin";

export const metadata: Metadata = { title: "Administration", robots: { index: false, follow: false } };
export default function AdminPage() { return <Admin section="overview" />; }
