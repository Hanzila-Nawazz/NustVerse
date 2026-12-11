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

export function safeNext(value: string | undefined, fallback = "/profile") {
  return value && /^\/(?![/\\])/.test(value) && !/[\\\x00-\x1f\x7f]/.test(value) ? value : fallback;
}

const signupKey = "nustverse.signup";

export function rememberSignup(email: string, name: string) {
  sessionStorage.setItem(signupKey, JSON.stringify({ email, name }));
}

export function signupName(email: string): string {
  const saved = sessionStorage.getItem(signupKey);
  if (!saved) return "";
  const signup = JSON.parse(saved) as { email: string; name: string };
  return signup.email === email ? signup.name : "";
}

export function clearSignup() {
  sessionStorage.removeItem(signupKey);
}
