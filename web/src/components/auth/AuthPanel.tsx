"use client";

import Link from "next/link";
import { useState } from "react";
import type { GateReason } from "@/lib/auth";
import { gateMessages } from "@/lib/auth";
import { validateNustEmail } from "@/lib/validation";
import { Badge } from "@/components/ui/Badge";
import { Field, fieldDescribedBy } from "@/components/ui/Field";
import formStyles from "@/components/ui/form.module.css";
import styles from "./AuthPanel.module.css";

type AuthPanelProps = {
  reason: GateReason | null;
  next: string;
};

type Tab = "signin" | "signup";
type View = "form" | "forgot" | "resend" | "verify-sent" | "signed-in";

const tabs: { id: Tab; label: string }[] = [
  { id: "signin", label: "Sign in" },
  { id: "signup", label: "Create account" },
];

function focusFirstError(errors: Record<string, string>) {
  const id = Object.keys(errors)[0];
  if (!id) return;
  window.requestAnimationFrame(() => {
    document.getElementById(id)?.focus();
  });
}

export function AuthPanel({ reason, next }: AuthPanelProps) {
  const [tab, setTab] = useState<Tab>("signin");
  const [view, setView] = useState<View>("form");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function switchTab(nextTab: Tab) {
    setTab(nextTab);
    setView("form");
    setSent(false);
    setErrors({});
  }

  function handleSignIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    const emailError = validateNustEmail(email);
    if (emailError) nextErrors["signin-email"] = emailError;
    if (!password) nextErrors["signin-password"] = "Enter your password.";

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      focusFirstError(nextErrors);
      return;
    }

    setView("signed-in");
  }

  function handleSignUp(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};

    if (fullName.trim().length < 2) {
      nextErrors["signup-name"] = "Enter your full name as it appears on your CMS.";
    }

    const emailError = validateNustEmail(email);
    if (emailError) nextErrors["signup-email"] = emailError;

    if (password.length < 10) {
      nextErrors["signup-password"] = "Use at least 10 characters.";
    }

    if (confirmPassword !== password) {
      nextErrors["signup-confirm"] = "The passwords do not match.";
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      focusFirstError(nextErrors);
      return;
    }

    setSignupEmail(email.trim().toLowerCase());
    setView("verify-sent");
  }

  function handleEmailOnly(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const emailError = validateNustEmail(email);
    const key = view === "forgot" ? "forgot-email" : "resend-email";

    if (emailError) {
      const nextErrors = { [key]: emailError };
      setErrors(nextErrors);
      focusFirstError(nextErrors);
      return;
    }

    setErrors({});
    setSent(true);
  }

  const emailHint = (
    <>
      Accepted domains: @seecs.edu.pk, @student.nust.edu.pk, @nust.edu.pk.
    </>
  );

  return (
    <div className={styles.panel}>
      {reason ? (
        <div className={styles.notice}>
          <p className={styles.noticeLabel}>Verified access required</p>
          <p>{gateMessages[reason]}</p>
        </div>
      ) : null}

      {view === "form" ? (
        <>
          <div className={styles.tabs} role="group" aria-label="Account access">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                className={styles.tab}
                aria-pressed={tab === item.id}
                onClick={() => switchTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === "signin" ? (
            <form className={styles.form} onSubmit={handleSignIn} noValidate>
              <Field
                id="signin-email"
                label="NUST email"
                required
                hint={emailHint}
                error={errors["signin-email"]}
              >
                <input
                  id="signin-email"
                  className={formStyles.input}
                  type="email"
                  name="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  onBlur={() => {
                    if (!email) return;
                    const emailError = validateNustEmail(email);
                    setErrors((current) => ({
                      ...current,
                      "signin-email": emailError ?? "",
                    }));
                  }}
                  aria-invalid={Boolean(errors["signin-email"])}
                  aria-describedby={fieldDescribedBy(
                    "signin-email",
                    emailHint,
                    errors["signin-email"],
                  )}
                />
              </Field>

              <Field
                id="signin-password"
                label="Password"
                required
                error={errors["signin-password"]}
              >
                <input
                  id="signin-password"
                  className={formStyles.input}
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-invalid={Boolean(errors["signin-password"])}
                  aria-describedby={fieldDescribedBy(
                    "signin-password",
                    undefined,
                    errors["signin-password"],
                  )}
                />
              </Field>

              <div className={styles.actions}>
                <button
                  className={`${formStyles.button} ${formStyles.primary} ${styles.submit}`}
                  type="submit"
                >
                  Sign in
                </button>
                <button
                  className={styles.textButton}
                  type="button"
                  onClick={() => {
                    setView("forgot");
                    setSent(false);
                    setErrors({});
                  }}
                >
                  Forgot password?
                </button>
              </div>

              <p className={styles.altAction}>
                Need to verify your email?{" "}
                <button
                  className={styles.inlineLink}
                  type="button"
                  onClick={() => {
                    setView("resend");
                    setSent(false);
                    setErrors({});
                  }}
                >
                  Resend verification email
                </button>
              </p>
            </form>
          ) : (
            <form className={styles.form} onSubmit={handleSignUp} noValidate>
              <Field
                id="signup-name"
                label="Full name"
                required
                error={errors["signup-name"]}
              >
                <input
                  id="signup-name"
                  className={formStyles.input}
                  type="text"
                  name="name"
                  autoComplete="name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  aria-invalid={Boolean(errors["signup-name"])}
                  aria-describedby={fieldDescribedBy(
                    "signup-name",
                    undefined,
                    errors["signup-name"],
                  )}
                />
              </Field>

              <Field
                id="signup-email"
                label="NUST email"
                required
                hint={emailHint}
                error={errors["signup-email"]}
              >
                <input
                  id="signup-email"
                  className={formStyles.input}
                  type="email"
                  name="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  onBlur={() => {
                    if (!email) return;
                    const emailError = validateNustEmail(email);
                    setErrors((current) => ({
                      ...current,
                      "signup-email": emailError ?? "",
                    }));
                  }}
                  aria-invalid={Boolean(errors["signup-email"])}
                  aria-describedby={fieldDescribedBy(
                    "signup-email",
                    emailHint,
                    errors["signup-email"],
                  )}
                />
              </Field>

              <Field
                id="signup-password"
                label="Password"
                required
                hint="At least 10 characters."
                error={errors["signup-password"]}
              >
                <input
                  id="signup-password"
                  className={formStyles.input}
                  type="password"
                  name="new-password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-invalid={Boolean(errors["signup-password"])}
                  aria-describedby={fieldDescribedBy(
                    "signup-password",
                    "At least 10 characters.",
                    errors["signup-password"],
                  )}
                />
              </Field>

              <Field
                id="signup-confirm"
                label="Confirm password"
                required
                error={errors["signup-confirm"]}
              >
                <input
                  id="signup-confirm"
                  className={formStyles.input}
                  type="password"
                  name="confirm-password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  aria-invalid={Boolean(errors["signup-confirm"])}
                  aria-describedby={fieldDescribedBy(
                    "signup-confirm",
                    undefined,
                    errors["signup-confirm"],
                  )}
                />
              </Field>

              <button
                className={`${formStyles.button} ${formStyles.primary} ${styles.submit}`}
                type="submit"
              >
                Create account
              </button>

              <p className={styles.smallPrint}>
                Your email must belong to an official NUST domain. Accounts are
                only activated after the verification link is opened.
              </p>
            </form>
          )}
        </>
      ) : null}

      {view === "forgot" || view === "resend" ? (
        <div className={styles.altView}>
          <button
            className={styles.textButton}
            type="button"
            onClick={() => {
              setView("form");
              setTab("signin");
              setSent(false);
              setErrors({});
            }}
          >
            <span aria-hidden="true">←</span> Back to sign in
          </button>

          <h2 className={styles.altTitle}>
            {view === "forgot" ? "Reset your password." : "Resend verification."}
          </h2>
          <p className={styles.altLead}>
            {view === "forgot"
              ? "Enter your NUST email. If an account exists, we will send a reset link."
              : "Enter the NUST email you registered with. We will send a fresh verification link."}
          </p>

          {sent ? (
            <div className={styles.confirmation} role="status">
              <Badge tone="blue">Email sent</Badge>
              <p>
                Check the inbox for {email.trim().toLowerCase()}. The link
                expires in 24 hours.
              </p>
            </div>
          ) : (
            <form className={styles.form} onSubmit={handleEmailOnly} noValidate>
              <Field
                id={view === "forgot" ? "forgot-email" : "resend-email"}
                label="NUST email"
                required
                hint={emailHint}
                error={errors[view === "forgot" ? "forgot-email" : "resend-email"]}
              >
                <input
                  id={view === "forgot" ? "forgot-email" : "resend-email"}
                  className={formStyles.input}
                  type="email"
                  name="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  aria-invalid={Boolean(
                    errors[view === "forgot" ? "forgot-email" : "resend-email"],
                  )}
                  aria-describedby={fieldDescribedBy(
                    view === "forgot" ? "forgot-email" : "resend-email",
                    emailHint,
                    errors[view === "forgot" ? "forgot-email" : "resend-email"],
                  )}
                />
              </Field>
              <button
                className={`${formStyles.button} ${formStyles.primary} ${styles.submit}`}
                type="submit"
              >
                {view === "forgot" ? "Send reset link" : "Resend verification email"}
              </button>
            </form>
          )}
        </div>
      ) : null}

      {view === "verify-sent" ? (
        <div className={styles.terminal}>
          <Badge tone="blue">Verification sent</Badge>
          <h2 className={styles.altTitle}>Check your NUST inbox.</h2>
          <p className={styles.altLead}>
            We sent a verification link to <strong>{signupEmail}</strong>. Open
            it to activate your account before signing in.
          </p>
          <div className={formStyles.actions}>
            <button
              className={`${formStyles.button} ${formStyles.primary}`}
              type="button"
              onClick={() => {
                setView("resend");
                setSent(false);
                setErrors({});
              }}
            >
              Resend verification email
            </button>
            <button
              className={`${formStyles.button} ${formStyles.secondary}`}
              type="button"
              onClick={() => {
                setTab("signin");
                setView("form");
                setErrors({});
              }}
            >
              Back to sign in
            </button>
          </div>
        </div>
      ) : null}

      {view === "signed-in" ? (
        <div className={styles.terminal}>
          <Badge tone="success">Signed in</Badge>
          <h2 className={styles.altTitle}>You are signed in.</h2>
          <p className={styles.altLead}>
            This demo session unlocks the download, bookmark, and upload
            actions used in the interface review.
          </p>
          <div className={formStyles.actions}>
            <Link
              className={`${formStyles.button} ${formStyles.primary}`}
              href={next}
            >
              Continue
            </Link>
            <Link
              className={`${formStyles.button} ${formStyles.secondary}`}
              href="/profile"
            >
              Open profile
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
