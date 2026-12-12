"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useSession } from "@/lib/session";

/** Signed-in visitors land on their dashboard instead of the public page. */
export function SignedInRedirect() {
  const user = useSession();
  const router = useRouter();
  useEffect(() => {
    if (user) router.replace("/dashboard");
  }, [router, user]);
  return null;
}
