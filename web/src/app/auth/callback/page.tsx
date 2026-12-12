import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { MicrosoftCallback } from "@/components/auth/MicrosoftCallback";

export const metadata: Metadata = {
  title: "Microsoft sign-in",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function MicrosoftCallbackPage() {
  return (
    <AuthShell title="Microsoft sign-in" lead="Finishing sign-in with your NUST Microsoft account.">
      <MicrosoftCallback />
    </AuthShell>
  );
}
