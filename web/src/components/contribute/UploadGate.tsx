"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useAllowed } from "@/lib/staffSession";
import { surface } from "@/components/surface/Surface";

/** Upload pages need upload edit access. Roles without it see a short explanation instead of the form. */
export function UploadGate({ children }: { children: ReactNode }) {
  if (useAllowed("upload", "edit")) return <>{children}</>;
  return <div className={surface.empty} data-explain="contribute.gate" role="status">
    <h2>Uploads are not part of your role</h2>
    <p>Your account can browse the archive but cannot share material. Ask an administrator if you need upload access.</p>
    <Link className={surface.secondary} href="/browse">Browse the archive</Link>
  </div>;
}
