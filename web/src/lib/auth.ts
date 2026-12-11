export type GateReason = "download" | "bookmark" | "vote" | "upload";

export const gateMessages: Record<GateReason, string> = {
  download:
    "Verified NUST student sign-in is required to download files. Sign in with your official NUST email to continue.",
  bookmark:
    "Verified NUST student sign-in is required to save bookmarks. Sign in to keep resources attached to your profile.",
  vote:
    "Verified NUST student sign-in is required to mark material as helpful. Sign in to vote on resources.",
  upload:
    "Verified NUST student sign-in is required to upload material. Sign in before submitting files for review.",
};

export function isGateReason(value: string | undefined): value is GateReason {
  return (
    value === "download" ||
    value === "bookmark" ||
    value === "vote" ||
    value === "upload"
  );
}

export function authGateHref(reason: GateReason, next = "/browse") {
  return `/auth?reason=${reason}&next=${encodeURIComponent(next)}`;
}
