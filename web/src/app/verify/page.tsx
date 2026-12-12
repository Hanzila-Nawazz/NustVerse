import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { VerifyPanel } from "@/components/auth/VerifyPanel";

export const metadata: Metadata = {
  title: "Email link",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const headings: Record<string, { title: string; lead: string }> = {
  signup: { title: "Create your password", lead: "Last step. You will use it to sign in with your NUST email." },
  recovery: { title: "Choose a new password", lead: "It replaces the old one and signs you out everywhere else." },
};

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ type?: string | string[] }> }) {
  const { type } = await searchParams;
  const heading = headings[String(type)] ??
    { title: "Verify your NUST email", lead: "One step left before you can download and upload course files." };
  return (
    <AuthShell title={heading.title} lead={heading.lead}>
      <VerifyPanel />
    </AuthShell>
  );
}
