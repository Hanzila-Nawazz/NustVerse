import { api } from "./api";
import { safeNext } from "./auth";

const flowKey = "nustverse.microsoft";

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export async function startMicrosoftSignIn(next: string) {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const { authorize_url } = await api.startAzureOAuth(window.location.origin, base64url(new Uint8Array(digest)));
  sessionStorage.setItem(flowKey, JSON.stringify({ verifier, next }));
  window.location.assign(authorize_url);
}

export function takeMicrosoftFlow() {
  const saved = sessionStorage.getItem(flowKey);
  sessionStorage.removeItem(flowKey);
  if (!saved) return null;
  let flow: { verifier?: string; next?: string } | null;
  try {
    flow = JSON.parse(saved);
  } catch {
    return null;
  }
  if (typeof flow?.verifier !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(flow.verifier)) return null;
  return { verifier: flow.verifier, next: safeNext(typeof flow.next === "string" ? flow.next : undefined, "/dashboard") };
}

export function microsoftCallbackError(code: string, description: string) {
  if (code === "email_domain_not_allowed" || /email domain is not allowed/i.test(description)) {
    return "Use a Microsoft account with an official NUST email address accepted by NustVerse.";
  }
  if (code === "access_denied" || /cancelled|canceled|access_denied/i.test(description)) {
    return "Microsoft sign-in was cancelled or access was denied. You can try again.";
  }
  if (code === "azure_tenant_not_allowed" || /AADSTS50020|AADSTS50105/i.test(description)) {
    return "Sign in with your NUST Microsoft account.";
  }
  if (code === "provider_email_needs_verification" || /unverified email/i.test(description)) {
    return "Microsoft could not verify your NUST email. Check your inbox for a verification message.";
  }
  return "Microsoft sign-in could not be completed. Please try again.";
}
