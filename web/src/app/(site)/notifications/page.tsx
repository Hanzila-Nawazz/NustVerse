import type { Metadata } from "next";
import { NotificationsPage } from "@/components/account/NotificationsPage";
import { Protected } from "@/lib/session";

export const metadata: Metadata = {
  title: "Notifications",
  description: "Updates on your uploads and the courses you follow.",
  robots: { index: false, follow: false },
};

export default function NotificationsRoute() {
  return (
    <Protected next="/notifications">
      <NotificationsPage />
    </Protected>
  );
}
