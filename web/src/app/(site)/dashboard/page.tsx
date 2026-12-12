import type { Metadata } from "next";
import { Dashboard } from "@/components/dashboard/Dashboard";
import { Protected } from "@/lib/session";

export const metadata: Metadata = {
  title: "Dashboard",
  robots: { index: false },
};

export default function DashboardPage() {
  return (
    <Protected next="/dashboard">
      <Dashboard />
    </Protected>
  );
}
