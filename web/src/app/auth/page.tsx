import type { Metadata } from "next";
import { AuthPanel } from "@/components/auth/AuthPanel";
import { AuthShell } from "@/components/auth/AuthShell";
import { isGateReason, safeNext } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Sign in",
  description:
    "Sign in with your official NUST email to download, bookmark, and upload course material.",
  robots: { index: false, follow: false },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function readOne(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function AuthPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const reasonParam = readOne(params.reason);
  const reason = isGateReason(reasonParam) ? reasonParam : null;
  const requestedNext = readOne(params.next);
  const next = safeNext(requestedNext, "/dashboard");

  return (
    <AuthShell title="Your NustVerse account" lead="Use your official NUST email to download, bookmark and upload course files.">
      <AuthPanel reason={reason} next={next} />
    </AuthShell>
  );
}
