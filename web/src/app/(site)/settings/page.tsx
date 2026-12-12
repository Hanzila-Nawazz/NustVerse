import type { Metadata } from "next";
import { SettingsPage } from "@/components/account/SettingsPage";
import { Protected } from "@/lib/session";

export const metadata: Metadata = {
  title: "Settings",
  description: "Choose how NustVerse keeps you informed.",
  robots: { index: false, follow: false },
};

export default function SettingsRoute() {
  return (
    <Protected next="/settings">
      <SettingsPage />
    </Protected>
  );
}
