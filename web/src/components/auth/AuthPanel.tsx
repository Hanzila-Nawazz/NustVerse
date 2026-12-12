"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { GateReason } from "@/lib/auth";
import { gateMessages, rememberSignup } from "@/lib/auth";
import { PASSWORD_HINT, validateNustEmail, validatePassword } from "@/lib/validation";
import { api, ApiError, errorMessage, setSession } from "@/lib/api";
import { startMicrosoftSignIn } from "@/lib/microsoft";
import { landingCampuses } from "@/lib/landingCatalogue";
import { useSession } from "@/lib/session";
import { Icon } from "@/components/ui/Icon";
import { Field, fieldDescribedBy } from "@/components/ui/Field";
import { PasswordInput } from "@/components/ui/PasswordInput";
import formStyles from "@/components/ui/form.module.css";
import styles from "./AuthPanel.module.css";

type AuthPanelProps = {
  reason: GateReason | null;
  next: string;
};

type Tab = "signin" | "signup";
type View = "form" | "forgot" | "resend" | "verify-sent";

const tabs: { id: Tab; label: string }[] = [
  { id: "signin", label: "Sign in" },
  { id: "signup", label: "Create account" },
];

function focusAfterRender(id: string | undefined) {
  if (!id) return;
  window.requestAnimationFrame(() => {
    document.getElementById(id)?.focus();
  });
}

// School links carry an id or an abbreviation (for example ?school=SEECS).
const schoolNames = new Map(landingCampuses.flatMap((campus) => campus.schools.flatMap((school) =>
  [[school.id, school.abbr], [school.abbr.toLowerCase(), school.abbr]] as [string, string][])));

/** One calm line naming where the visitor goes after signing in. */
function destinationLine(next: string): string {
  const url = new URL(next, "http://local");
  if (url.pathname === "/browse") {
    const param = url.searchParams.get("school") ?? "";
    const school = schoolNames.get(param) ?? schoolNames.get(param.toLowerCase());
    return school ? `Sign in to open ${school} course files.` : "Sign in to browse course files.";
  }
  if (url.pathname.startsWith("/contribute")) return "Sign in to upload course files.";
  if (url.pathname.startsWith("/courses/")) return "Sign in to open this course.";
  return "";
}

export function AuthPanel({ reason, next }: AuthPanelProps) {
  const [tab, setTab] = useState<Tab>("signin");
  // Landing page "Create account" links open the sign-up tab with ?tab=signup.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "signup") setTab("signup");
  }, []);
  const [view, setView] = useState<View>("form");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  // Inbox named by the API. For a student it is the student.nust.edu.pk address.
  const [inbox, setInbox] = useState("");
  const [sent, setSent] = useState(false);
  const user = useSession();
  const router = useRouter();
  // Signed in (just now or already): continue to the page that sent them here.
  useEffect(() => {
    if (user) router.replace(next);
  }, [user, next, router]);
  const [domains, setDomains] = useState<string[]>();
  const [domainError, setDomainError] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");

  async function handleMicrosoftSignIn() {
    if (pending) return;
    setPending(true);
    setFailure("");
    try {
      await startMicrosoftSignIn(next);
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    api.allowedDomains(controller.signal).then(({ domains }) => setDomains(domains))
      .catch((error) => {
        if (!controller.signal.aborted) setDomainError(errorMessage(error));
      });
    return () => controller.abort();
  }, []);

  const [errors, setErrors] = useState<Record<string, string>>({});

  function switchTab(nextTab: Tab) {
    setTab(nextTab);
    setView("form");
    setSent(false);
    setErrors({});
    setFailure("");
  }

  function handleTabKey(event: React.KeyboardEvent<HTMLButtonElement>, current: Tab) {
    let nextTab: Tab;
    switch (event.key) {
      case "ArrowLeft":
      case "ArrowRight":
        nextTab = current === "signin" ? "signup" : "signin";
        break;
      case "Home":
        nextTab = "signin";
        break;
      case "End":
        nextTab = "signup";
        break;
      default:
        return;
    }
    event.preventDefault();
    switchTab(nextTab);
    document.getElementById(`auth-tab-${nextTab}`)?.focus();
  }

  function backToSignIn() {
    switchTab("signin");
    focusAfterRender("auth-tab-signin");
  }

  async function handleSignIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const nextErrors: Record<string, string> = {};
    const emailError = validateNustEmail(email);
    if (emailError) nextErrors["signin-email"] = emailError;
    if (!password || password.length > 128) nextErrors["signin-password"] = "Enter your password (up to 128 characters).";

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      focusAfterRender(Object.keys(nextErrors)[0]);
      return;
    }

    setPending(true);
    setFailure("");
    try {
      const session = await api.login(email.trim().toLowerCase(), password);
      setSession(session);
      setPassword("");
      focusAfterRender("auth-signed-in");
    } catch (error) {
      setFailure(error instanceof ApiError && error.status === 401
        ? "Check your email and password. If you just signed up, verify your email first."
        : errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function handleSignUp(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !domains?.length) return;
    const nextErrors: Record<string, string> = {};

    if (fullName.trim().length < 2 || fullName.trim().length > 120) {
      nextErrors["signup-name"] = "Enter your full name as it appears on your CMS.";
    }

    const emailError = validateNustEmail(email, domains);
    if (emailError) nextErrors["signup-email"] = emailError;

    const passwordError = validatePassword(password);
    if (passwordError) nextErrors["signup-password"] = passwordError;

    if (confirmPassword !== password) {
      nextErrors["signup-confirm"] = "The passwords do not match.";
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      focusAfterRender(Object.keys(nextErrors)[0]);
      return;
    }

    setPending(true);
    setFailure("");
    const address = email.trim().toLowerCase();
    try {
      const sentTo = (await api.register(address, password)).email;
      rememberSignup(sentTo, fullName.trim());
      setInbox(sentTo);
      setPassword("");
      setConfirmPassword("");
      setView("verify-sent");
      focusAfterRender("auth-verification-sent");
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function handleEmailOnly(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const emailError = validateNustEmail(email);
    const key = view === "forgot" ? "forgot-email" : "resend-email";

    if (emailError) {
      const nextErrors = { [key]: emailError };
      setErrors(nextErrors);
      focusAfterRender(key);
      return;
    }

    setErrors({});
    setPending(true);
    setFailure("");
    try {
      const address = email.trim().toLowerCase();
      setInbox((await (view === "forgot" ? api.reset(address) : api.resend(address))).email);
      setSent(true);
      focusAfterRender("auth-email-sent");
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  const emailHint = domains?.length
    ? "Use your NUST email, for example name@seecs.edu.pk."
    : domainError || (domains ? "Registration is currently unavailable." : "Loading accepted domains…");
  const signedIn = Boolean(user) && !pending;
  const typedEmail = email.trim().toLowerCase();
  const destination = destinationLine(next);
  // A sign-in that raced another session change is not the visitor's mistake; hide it once signed in.
  const feedback = failure && !user ? <p className={formStyles.error} role="alert">{failure}</p> : null;
  const microsoft = (
    <div className={styles.provider}>
      <button
        className={`${formStyles.button} ${formStyles.secondary}`}
        type="button"
        disabled={pending}
        onClick={handleMicrosoftSignIn}
      >
        <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 16 16">
          <rect width="7.5" height="7.5" fill="#f25022" />
          <rect x="8.5" width="7.5" height="7.5" fill="#7fba00" />
          <rect y="8.5" width="7.5" height="7.5" fill="#00a4ef" />
          <rect x="8.5" y="8.5" width="7.5" height="7.5" fill="#ffb900" />
        </svg>
        Sign in with Microsoft
      </button>
      <div className={styles.providerDivider}>or</div>
    </div>
  );

  return (
    <div className={styles.panel}>
      {!reason && destination ? <p className={styles.destination}>{destination}</p> : null}
      {reason ? (
        <div className={styles.notice}>
          <p className={styles.noticeLabel}>Verified access required</p>
          <p>{gateMessages[reason]}</p>
        </div>
      ) : null}

      {view === "form" && !signedIn ? (
        <>
          <div className={styles.tabs} role="tablist" aria-label="Account access">
            {tabs.map((item) => (
              <button
                key={item.id}
                id={`auth-tab-${item.id}`}
                type="button"
                role="tab"
                className={styles.tab}
                aria-selected={tab === item.id}
                aria-controls={`auth-panel-${item.id}`}
                tabIndex={tab === item.id ? 0 : -1}
                onClick={() => switchTab(item.id)}
                onKeyDown={(event) => handleTabKey(event, item.id)}
                disabled={pending}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div id="auth-panel-signin" role="tabpanel" aria-labelledby="auth-tab-signin" hidden={tab !== "signin"}>
            {tab === "signin" ? microsoft : null}
            {tab === "signin" ? (
              <form className={styles.form} onSubmit={handleSignIn} noValidate>
                {feedback}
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
                    required
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      setErrors((current) => ({ ...current, "signin-email": "" }));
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
                  <PasswordInput
                    id="signin-password"
                    name="password"
                    autoComplete="current-password"
                    required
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
                    type="submit" disabled={pending}
                  >
                    Sign in
                  </button>
                  <button
                    className={styles.textButton}
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      setView("forgot");
                      setFailure("");
                      setSent(false);
                      setErrors({});
                      focusAfterRender("auth-email-action");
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
                    disabled={pending}
                    onClick={() => {
                      setView("resend");
                      setFailure("");
                      setSent(false);
                      setErrors({});
                      focusAfterRender("auth-email-action");
                    }}
                  >
                    Resend verification email
                  </button>
                </p>
              </form>
            ) : null}
          </div>

          <div id="auth-panel-signup" role="tabpanel" aria-labelledby="auth-tab-signup" hidden={tab !== "signup"}>
            {tab === "signup" ? microsoft : null}
            {tab === "signup" ? (
              <form className={styles.form} onSubmit={handleSignUp} noValidate>
                {feedback}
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
                    required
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
                    required
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      setErrors((current) => ({ ...current, "signup-email": "" }));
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
                  hint={PASSWORD_HINT}
                  error={errors["signup-password"]}
                >
                  <PasswordInput
                    id="signup-password"
                    name="new-password"
                    autoComplete="new-password"
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    aria-invalid={Boolean(errors["signup-password"])}
                    aria-describedby={fieldDescribedBy(
                      "signup-password",
                      PASSWORD_HINT,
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
                  <PasswordInput
                    id="signup-confirm"
                    name="confirm-password"
                    autoComplete="new-password"
                    required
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
                  type="submit" disabled={pending || !domains?.length}
                >
                  Create account
                </button>

                <p className={styles.smallPrint}>
                  Your email must belong to an official NUST domain. Accounts are
                  only activated after the verification link is opened.
                </p>
              </form>
            ) : null}
          </div>
        </>
      ) : null}

      {(view === "forgot" || view === "resend") && !signedIn ? (
        <div className={styles.altView}>
          <button
            className={styles.textButton}
            type="button"
            disabled={pending}
            onClick={backToSignIn}
          >
            <span aria-hidden="true">←</span> Back to sign in
          </button>

          <h2 id="auth-email-action" className={styles.altTitle} tabIndex={-1}>
            {view === "forgot" ? "Reset your password." : "Resend verification."}
          </h2>
          <p className={styles.altLead}>
            {view === "forgot"
              ? "Enter your NUST email. If an account exists, we will send a reset link."
              : "Enter the NUST email you registered with. We will send a fresh verification link."}
          </p>

          {sent ? (
            <div id="auth-email-sent" className={styles.confirmation} role="status" tabIndex={-1}>
              <p className={styles.statusLine}><Icon name="mail" size={15} /> Email sent</p>
              <p>
                Open the link we sent to <strong>{inbox}</strong>. It expires in 24 hours.
              </p>
              {view === "forgot" && inbox !== typedEmail ? (
                <p>If you first signed up with {typedEmail}, check that inbox too.</p>
              ) : null}
            </div>
          ) : (
            <form className={styles.form} onSubmit={handleEmailOnly} noValidate>
              {feedback}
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
                  required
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
                type="submit" disabled={pending}
              >
                {view === "forgot" ? "Send reset link" : "Resend verification email"}
              </button>
            </form>
          )}
        </div>
      ) : null}

      {view === "verify-sent" && !signedIn ? (
        <div className={styles.terminal}>
          <p className={styles.statusLine}><Icon name="mail" size={15} /> Verification sent</p>
          <h2 id="auth-verification-sent" className={styles.altTitle} tabIndex={-1}>Check your NUST inbox.</h2>
          <p className={styles.altLead}>
            Open the link we sent to <strong>{inbox}</strong> before signing in.
          </p>
          {inbox !== typedEmail ? (
            <p className={styles.altLead}>
              That is your student inbox. You can sign in with either address.
            </p>
          ) : null}
          <div className={formStyles.actions}>
            <button
              className={`${formStyles.button} ${formStyles.primary}`}
              type="button"
              onClick={() => {
                setView("resend");
                setFailure("");
                setSent(false);
                setErrors({});
                focusAfterRender("auth-email-action");
              }}
            >
              Resend verification email
            </button>
            <button
              className={`${formStyles.button} ${formStyles.secondary}`}
              type="button"
              onClick={backToSignIn}
            >
              Back to sign in
            </button>
          </div>
        </div>
      ) : null}

      {signedIn ? (
        <div className={styles.terminal}>
          <p className={styles.statusLine} data-tone="success"><Icon name="check" size={15} /> Signed in</p>
          <h2 id="auth-signed-in" className={styles.altTitle} tabIndex={-1}>You are signed in.</h2>
          <p className={styles.altLead}>
            Continue to the archive or open your academic profile.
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
