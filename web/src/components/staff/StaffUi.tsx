"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Skeleton } from "@/components/ui/Skeleton";
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { PageHeader } from "@/components/PageHeader";
import { Field } from "@/components/ui/Field";
import { Badge } from "@/components/ui/Badge";
import { useSession } from "@/lib/session";
import { useStaffSession } from "@/lib/staffSession";
import { hasStaffAccess, staffError, type StaffArea } from "@/lib/staffApi";
import type { Page } from "@/lib/api-types";
import browse from "@/app/(site)/browse/browse.module.css";
import drawer from "@/components/browse/ResourceDetailDrawer.module.css";
import form from "@/components/ui/form.module.css";
import css from "./Staff.module.css";

export const primary = `${form.button} ${form.primary}`;
export const secondary = `${form.button} ${form.secondary}`;

export function label(value: string) {
  return value.replaceAll("_", " ").replace(/^./, (first) => first.toUpperCase());
}

const date = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });
export function DateTime({ value }: { value: string }) {
  return <time dateTime={value}>{date.format(new Date(value))}</time>;
}

export function Status({ value }: { value: string }) {
  const tone = ["published", "approved", "active", "clean", "passed"].includes(value) ? "success"
    : ["rejected", "suspended", "hidden", "flagged", "check_failed", "infected"].includes(value) ? "danger"
    : /^(pending|changes|escalated)/.test(value) ? "warning" : "neutral";
  return <Badge tone={tone}>{label(value)}</Badge>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className={browse.empty}>{children}</div>;
}

export function StaffGate({ area, children }: { area: StaffArea; children: ReactNode }) {
  const user = useSession();
  const { profile, error, refresh } = useStaffSession();
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (user === null) router.replace(`/auth?next=${encodeURIComponent(pathname + window.location.search)}`);
  }, [pathname, router, user]);

  if (user && hasStaffAccess(profile, area)) return <div key={user}>{children}</div>;
  const denied = !!profile;
  return <>
    <PageHeader eyebrow="NustVerse" title={area === "admin" ? "Administration" : "Review"} />
    <div className={`container ${css.single}`}><Empty>
      {denied ? <><h2>You do not have access</h2><p>This area is restricted to authorised staff.</p><Link href="/">Return to the homepage</Link></>
        : error ? <><p className={form.error} role="alert">{error}</p><button className={secondary} onClick={refresh}>Try again</button></>
        : <p role="status">{user === null ? "Opening sign in…" : "Checking staff access…"}</p>}
    </Empty></div>
  </>;
}

export type NavItem = { href: string; label: string };
export function StaffLayout({ title, area, nav, active, children }: {
  title: string; area: string; nav: NavItem[]; active: string; children: ReactNode;
}) {
  const router = useRouter();
  return <>
    <PageHeader eyebrow={area} title={title} />
    <div className={`container ${css.layout}`}>
      <nav aria-label={`${area} sections`} className={css.side}>
        <ul>{nav.map((item) => <li key={item.href}>
          <Link href={item.href} aria-current={item.href === active ? "page" : undefined}>{item.label}</Link>
        </li>)}</ul>
        <Select label={`${area} section`} value={active} onChange={(event) => router.push(event.target.value)}
          options={nav.map((item) => ({ value: item.href, label: item.label }))} />
      </nav>
      <div className={css.stack}>{children}</div>
    </div>
  </>;
}

type Option = { value: string; label: string };
export function Select({ label: name, options, ...props }: Omit<ComponentProps<"select">, "id" | "children"> & {
  label: string; options: Option[];
}) {
  const id = useId();
  return <Field id={id} label={name} required={props.required}>
    <select {...props} id={id} className={form.select}>
      {options.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
    </select>
  </Field>;
}

export function Input({ label: name, ...props }: Omit<ComponentProps<"input">, "id"> & { label: string }) {
  const id = useId();
  return <Field id={id} label={name} required={props.required}>
    <input {...props} id={id} className={form.input} />
  </Field>;
}

export function Textarea({ label: name, ...props }: Omit<ComponentProps<"textarea">, "id"> & { label: string }) {
  const id = useId();
  return <Field id={id} label={name} required={props.required}>
    <textarea {...props} id={id} className={form.textarea} />
  </Field>;
}

export function useLoad<T>(key: string | number, load: (signal: AbortSignal) => Promise<T>) {
  const [rev, setRev] = useState(0);
  const [snapshot, setSnapshot] = useState<{ key: typeof key; rev: number; data?: T; error?: string }>();
  const loader = useRef(load);
  useEffect(() => { loader.current = load; }, [load]);
  useEffect(() => {
    const controller = new AbortController();
    loader.current(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setSnapshot({ key, rev, data }); },
      (error) => { if (!controller.signal.aborted) setSnapshot({ key, rev, error: staffError(error) }); },
    );
    return () => controller.abort();
  }, [key, rev]);
  const current = snapshot?.key === key ? snapshot : undefined;
  return {
    data: current?.data,
    error: current?.error,
    busy: !current || current.rev !== rev,
    reload: () => setRev((previous) => previous + 1),
  };
}

export function LoadFeedback({ busy, error, reload }: { busy: boolean; error?: string; reload: () => void }) {
  if (busy) return <Skeleton label="Loading…" variant="lines" count={4} />;
  if (error) return <div><p className={form.error} role="alert">{error}</p><button className={secondary} onClick={reload}>Try again</button></div>;
  return null;
}

type Column<T> = { label: string; cell: (item: T) => ReactNode };
export function StaffList<T>({ name, items, rowKey, columns, empty }: {
  name: string; items: T[]; rowKey: (item: T) => string; columns: Column<T>[]; empty: string;
}) {
  if (!items.length) return <Empty><p>{empty}</p></Empty>;
  return <>
    <table className={css.table}>
      <caption className={css.srOnly}>{name}</caption>
      <thead><tr>{columns.map((column) => <th key={column.label} scope="col">{column.label}</th>)}</tr></thead>
      <tbody>{items.map((item) => <tr key={rowKey(item)}>{columns.map((column, index) => index === 0
        ? <th key={column.label} scope="row">{column.cell(item)}</th>
        : <td key={column.label}>{column.cell(item)}</td>)}</tr>)}</tbody>
    </table>
    <ul className={css.cards} role="list" aria-label={name}>{items.map((item) => <li key={rowKey(item)}>
      <p className={css.cardTitle}>{columns[0].cell(item)}</p>
      <dl>{columns.slice(1).map((column) => <div key={column.label}>
        <dt>{column.label}</dt><dd>{column.cell(item)}</dd>
      </div>)}</dl>
    </li>)}</ul>
  </>;
}

export function Pagination({ value, onPage }: { value: Page<unknown>["pagination"]; onPage: (page: number) => void }) {
  const { page, total, has_more } = value;
  return <div className={`${form.actions} ${css.pagination}`}>
    <button type="button" className={secondary} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
    <p role="status">Page {page}{total !== undefined ? ` · ${total} total` : ""}</p>
    <button type="button" className={secondary} disabled={!has_more || page >= 500} onClick={() => onPage(page + 1)}>Next</button>
  </div>;
}

export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current;
    const trigger = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  return <dialog ref={ref} className={drawer.dialog} aria-labelledby={heading}
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <div className={drawer.panel}>
      <div className={drawer.top}><h2 id={heading} className={drawer.title}>{title}</h2>
        <button type="button" className={drawer.close} onClick={onClose} aria-label="Close panel">×</button>
      </div>
      <div className={drawer.scroll}>{children}</div>
    </div>
  </dialog>;
}

export function formText(data: FormData, key: string) {
  return String(data.get(key) ?? "").trim();
}

export function MutationForm({ children, action, reason = "required", confirm, submit, onSuccess, onError }: {
  children?: ReactNode; action: string; reason?: "required" | "optional" | "none"; confirm?: boolean;
  submit: (data: FormData, reason: string) => Promise<unknown>;
  onSuccess: () => void; onError?: (error: unknown) => string;
}) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const [confirmation, setConfirmation] = useState<FormData>();
  const confirmButton = useRef<HTMLButtonElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (confirmation) confirmButton.current?.focus(); }, [confirmation]);

  async function save(data: FormData) {
    if (pending) return;
    setPending(true);
    setFailure("");
    try {
      await submit(data, formText(data, "reason"));
      setConfirmation(undefined);
      onSuccess();
    } catch (error) {
      setFailure(onError ? onError(error) : error instanceof FormError ? error.message : staffError(error));
    } finally {
      setPending(false);
    }
  }

  return <form className={css.stack} onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (reason === "required" && !formText(data, "reason")) {
      setFailure("Enter a reason.");
      event.currentTarget.querySelector<HTMLElement>('[name="reason"]')?.focus();
      return;
    }
    if (confirm) {
      setFailure("");
      setConfirmation(data);
    } else void save(data);
  }}>
    <fieldset className={form.busyFields} disabled={pending || !!confirmation}>
      {children}
      {reason !== "none" && <Textarea label="Reason" name="reason" required={reason === "required"} maxLength={2000} />}
    </fieldset>
    {failure && <p className={form.error} role="alert">{failure}</p>}
    {confirmation ? <div className={css.confirm}>
      <p>Confirm this action to continue.</p>
      <div className={form.actions}>
        <button ref={confirmButton} className={primary} type="button" disabled={pending} onClick={() => void save(confirmation)}>
          {pending ? "Saving…" : `Confirm ${action.toLowerCase()}`}
        </button>
        <button className={secondary} type="button" disabled={pending} onClick={() => {
          setConfirmation(undefined);
          requestAnimationFrame(() => submitButton.current?.focus());
        }}>Cancel</button>
      </div>
    </div> : <div><button ref={submitButton} className={primary} disabled={pending}>{pending ? "Saving…" : action}</button></div>}
  </form>;
}

export class FormError extends Error {}
