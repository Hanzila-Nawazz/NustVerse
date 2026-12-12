"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage, setSession } from "@/lib/api";
import { microsoftCallbackError, takeMicrosoftFlow } from "@/lib/microsoft";
import formStyles from "@/components/ui/form.module.css";
import styles from "./AuthPanel.module.css";

export function MicrosoftCallback() {
  const router = useRouter();
  const started = useRef(false);
  const [failure, setFailure] = useState("");

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const url = new URL(window.location.href);
    const fragment = new URLSearchParams(url.hash.slice(1));
    const error = url.searchParams.get("error") ?? fragment.get("error") ?? "";
    const errorCode = url.searchParams.get("error_code") ?? fragment.get("error_code") ?? "";
    const description = url.searchParams.get("error_description") ?? fragment.get("error_description") ?? "";
    const code = url.searchParams.get("code");
    window.history.replaceState(window.history.state, "", url.pathname);

    async function finish() {
      try {
        const flow = takeMicrosoftFlow();
        if (error || errorCode || description) {
          setFailure(microsoftCallbackError(error === "access_denied" ? error : errorCode || error, description));
          return;
        }
        if (!flow || !code) {
          setFailure("Start Microsoft sign-in again from this browser tab.");
          return;
        }
        setSession(await api.finishAzureOAuth(code, flow.verifier));
        const profile = await api.profile();
        const onboarding = flow.next === "/profile" ? "/profile" : `/profile?next=${encodeURIComponent(flow.next)}`;
        router.replace(profile.is_profile_complete ? flow.next : onboarding);
      } catch (error) {
        setFailure(errorMessage(error));
      }
    }
    void finish();
  }, [router]);

  return (
    <div className={styles.terminal} data-explain="auth.callback">
      {failure ? (
        <>
          <p className={formStyles.error} role="alert">{failure}</p>
          <Link className={`${formStyles.button} ${formStyles.secondary}`} href="/auth">Back to sign in</Link>
        </>
      ) : <p role="status">Finishing Microsoft sign-in…</p>}
    </div>
  );
}
