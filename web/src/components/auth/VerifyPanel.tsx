"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, ApiError, errorMessage, setSession } from "@/lib/api";
import type { Session, Verification } from "@/lib/api-types";
import { PASSWORD_HINT, validatePassword } from "@/lib/validation";
import { Icon } from "@/components/ui/Icon";
import { Field } from "@/components/ui/Field";
import { PasswordInput } from "@/components/ui/PasswordInput";
import formStyles from "@/components/ui/form.module.css";
import styles from "./AuthPanel.module.css";

export function VerifyPanel() {
  const router = useRouter();
  const [proof, setProof] = useState<{ hash: string; type: Verification["type"] } | null>();
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [mismatch, setMismatch] = useState("");
  // Set when the link worked but the password was refused: the next try uses this session, not the spent link.
  const [opened, setOpened] = useState<Session | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [spent, setSpent] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hash = params.get("token_hash");
    const type = params.get("type");
    const supported = type === "signup" || type === "recovery" || type === "invite" ||
      type === "magiclink" || type === "email_change";
    setProof(hash && hash.length <= 4096 && supported ? { hash, type } : null);
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!proof || pending) return;
    setMismatch("");
    setError("");
    if (proof.type === "signup" || proof.type === "recovery") {
      const invalid = validatePassword(password);
      if (invalid) {
        setError(invalid);
        return;
      }
      if (password !== repeated) {
        setMismatch("The two passwords are not the same.");
        return;
      }
    }
    setPending(true);
    try {
      if (opened) {
        await api.choosePassword(opened, password);
        setSession(opened);
        router.replace("/profile");
        return;
      }
      const body = { token_hash: proof.hash };
      const result = await api.verify(proof.type === "signup" || proof.type === "recovery"
        ? { ...body, type: proof.type, password }
        : { ...body, type: proof.type });
      if ("access_token" in result && result.password_refused) {
        setOpened(result);
        setError(errorMessage(new ApiError(422, result.password_refused)));
        setPending(false);
      } else if ("access_token" in result) {
        setSession(result);
        router.replace("/profile");
      } else {
        setConfirmation(result.email_change_pending
          ? "Check your other inbox to finish changing your email."
          : "Your email address was updated.");
        window.history.replaceState(null, "", "/verify");
      }
    } catch (error) {
      setSpent(error instanceof ApiError && error.status === 401);
      setError(error instanceof ApiError && error.status === 401
        ? proof.type === "signup"
          ? "This link is invalid, expired, or already used. Go to Create account and enter your email again for a new one."
          : "This link is invalid, expired, or already used. Request a fresh email."
        : errorMessage(error));
      setPending(false);
    }
  }

  return (
    <div className={styles.panel}>
      {proof === undefined ? <p role="status">Checking your verification link…</p> : null}
      {proof === null && !confirmation ? (
        <div className={styles.altView} data-explain="auth.noLink">
          <p className={styles.altLead}>Open the link in your NUST inbox to confirm your email.</p>
          <Link className={styles.textButton} data-explain="auth.back" href="/auth">Back to sign in</Link>
        </div>
      ) : null}
      {confirmation ? (
        <div className={styles.confirmation} data-explain="auth.confirmation" role="status">
          <p className={styles.statusLine}><Icon name="mail" size={15} /> Email confirmation</p>
          <p>{confirmation}</p>
          <Link className={styles.textButton} data-explain="auth.openProfile" href="/profile">Open profile</Link>
        </div>
      ) : null}
      {proof && !confirmation ? (
        <form className={styles.form} onSubmit={submit} noValidate>
          {proof.type === "signup" || proof.type === "recovery" ? (
            <Field id="new-password" label={proof.type === "signup" ? "Password" : "New password"} required hint={PASSWORD_HINT} explain="auth.newPassword">
              <PasswordInput id="new-password" autoComplete="new-password" required aria-describedby="new-password-hint"
                value={password} onChange={(event) => setPassword(event.target.value)} />
            </Field>
          ) : null}
          {proof.type === "signup" || proof.type === "recovery" ? (
            <Field id="repeat-password" label="Confirm password" required error={mismatch} explain="auth.repeatPassword">
              <PasswordInput id="repeat-password" autoComplete="new-password" required
                aria-invalid={mismatch ? true : undefined} aria-describedby={mismatch ? "repeat-password-error" : undefined}
                value={repeated} onChange={(event) => { setRepeated(event.target.value); setMismatch(""); }} />
            </Field>
          ) : null}
          {error ? <p className={formStyles.error} data-explain="auth.error" role="alert">{error}</p> : null}
          {spent ? <Link className={styles.textButton} data-explain="auth.newLink" href="/auth">Get a new link</Link> : null}
          <button className={`${formStyles.button} ${formStyles.primary}`} data-explain="auth.verifySubmit" type="submit" disabled={pending}>
            {proof.type === "signup" ? "Create account" : proof.type === "recovery" ? "Reset password" : "Verify email"}
          </button>
        </form>
      ) : null}
    </div>
  );
}
