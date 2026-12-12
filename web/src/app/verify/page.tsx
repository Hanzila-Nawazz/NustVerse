import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { VerifyPanel } from "@/components/auth/VerifyPanel";

export const metadata: Metadata = {
  title: "Verify your email",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function VerifyPage() {
  return (
    <AuthShell title="Verify your NUST email" lead="One step left before you can download and upload course files.">
      <VerifyPanel />
    </AuthShell>
  );
}
