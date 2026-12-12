"use client";

import { useEffect } from "react";
import { ErrorScene, PrimaryAction, SecondaryAction } from "@/components/error/ErrorScene";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <ErrorScene
      code="500"
      title={<>Something crashed mid-lecture.</>}
      lead={<>Not your fault. This page hit an error while loading. Give it another go, and if it keeps
        happening, the team can trace it with code {error.digest ?? "unknown"}.</>}
      file={{
        name: "This page, as you asked for it",
        meta: "Half loaded · Uploaded by our servers · Just now",
        status: "Changes requested",
        reason: "Our side tripped over something. Retrying usually works.",
      }}
      actions={<>
        <SecondaryAction onClick={reset}>Try again</SecondaryAction>
        <PrimaryAction href="/">Back to home</PrimaryAction>
      </>}
    />
  );
}
