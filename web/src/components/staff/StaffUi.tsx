"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Skeleton } from "@/components/ui/Skeleton";
import { OptionCombobox } from "@/components/ui/OptionCombobox";
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { openFromRow, useBackdropClose } from "@/lib/pointer";
import { AdminIcon, type AdminIconName } from "@/components/admin/AdminIcon";
import { Card, PageFrame, StatusDot, surface, type Tone } from "@/components/surface/Surface";
import { useSession } from "@/lib/session";
import { devDemoPending } from "@/components/DevDemoSession";
import { useStaffSession } from "@/lib/staffSession";
import { ApiError } from "@/lib/api";
import { staffError, type StaffArea } from "@/lib/staffApi";
import { canOpen } from "@/lib/permissions";
import type { Page } from "@/lib/api-types";
import drawer from "@/components/browse/ResourceDetailDrawer.module.css";
import css from "./Staff.module.css";

export const primary = surface.primary;
export const secondary = surface.secondary;
export const small = `${surface.secondary} ${surface.small}`;

export function label(value: string) {
  return value.replaceAll("_", " ").replace(/^./, (first) => first.toUpperCase());
}

const date = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });
export function DateTime({ value }: { value: string }) {
  return <time dateTime={value} className={css.nowrap}>{date.format(new Date(value))}</time>;
}

export function statusTone(value: string): Tone {
  return ["published", "approved", "active", "clean", "passed"].includes(value) ? "success"
    : ["rejected", "suspended", "hidden", "flagged", "check_failed", "infected"].includes(value) ? "danger"
    : /^(pending|changes|escalated)/.test(value) ? "warning"
    : ["moderator", "administrator"].includes(value) ? "blue" : "neutral";
}

/** Status as a dot and plain text. */
export function Status({ value, name, explain }: { value: string; name?: string; explain?: string }) {
  return <StatusDot tone={statusTone(value)} explain={explain}>{name ?? label(value)}</StatusDot>;
}

/** Gives a small part the focus mode text of `explain` without changing the layout around it. */
export function Mark({ explain, children }: { explain?: string; children: ReactNode }) {
  return explain ? <span data-explain={explain} style={{ display: "contents" }}>{children}</span> : <>{children}</>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className={surface.empty}>{children}</div>;
}

/** White card with an admin icon tile; the standard frame for every staff list. */
export function StaffCard({ icon, title, sub, actions, children, index = 0, id, explain }: {
  /** Key of the focus mode text in lib/explain. */
  explain?: string;
  icon: AdminIconName; title: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode; index?: number; id?: string;
}) {
  return <Card icon={<AdminIcon name={icon} size={16} />} title={title} sub={sub} actions={actions} index={index} id={id} explain={explain}>
    {children}
  </Card>;
}

/** Compact search field for a card header. */
export function SearchBox({ label: name, placeholder, onSearch, explain }: { label: string; placeholder?: string; onSearch: (q: string) => void; explain?: string }) {
  const id = useId();
  return <form className={css.search} role="search" data-explain={explain} onSubmit={(event) => {
    event.preventDefault();
    onSearch(formText(new FormData(event.currentTarget), "q"));
  }}>
    <label className={surface.srOnly} htmlFor={id}>{name}</label>
    <AdminIcon name="search" size={16} className={css.searchIcon} />
    <input id={id} className={`${surface.input} ${css.searchInput}`} name="q" type="search" maxLength={200}
      placeholder={placeholder ?? name} />
  </form>;
}

export function StaffGate({ area, children }: { area: StaffArea; children: ReactNode }) {
  const user = useSession();
  const { profile, permissions, error, refresh } = useStaffSession();
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    // Local demo mode signs in by itself; do not bounce to sign in while it switches accounts.
    if (user === null && !devDemoPending()) router.replace(`/auth?next=${encodeURIComponent(pathname + window.location.search)}`);
  }, [pathname, router, user]);

  if (user && canOpen(profile, permissions, area)) return <div key={user}>{children}</div>;
  const denied = !!profile;
  return <PageFrame>
    <StaffCard icon={area === "admin" ? "settings" : "moderation"} title={area === "admin" ? "Administration" : "Review"}
      sub={denied ? "Restricted to authorised staff" : "Staff area"} explain="staff.no-access">
      {denied ? <Empty><h2>You do not have access</h2><p>This area is restricted to authorised staff.</p>
        <Link className={secondary} href="/">Return to the homepage</Link></Empty>
        : error ? <Empty><p className={surface.error} role="alert">{error}</p><button className={secondary} onClick={refresh}>Try again</button></Empty>
        : <p className={surface.muted} role="status">{user === null ? "Opening sign in…" : "Checking staff access…"}</p>}
    </StaffCard>
  </PageFrame>;
}

export type NavItem = { href: string; label: string; icon?: AdminIconName; explain?: string };
export type NavGroup = { key: string; label: string; icon: AdminIconName; href: string; explain?: string };

/** Staff page frame: a small title, optional group tabs, then section tabs, then the content. */
export function StaffLayout({ title, area, nav, active, groups, activeGroup, children }: {
  title: string; area: string; nav: NavItem[]; active: string;
  groups?: NavGroup[]; activeGroup?: string; children: ReactNode;
}) {
  const tabs = useRef<HTMLElement>(null);
  // Keep the current section tab in view when the row scrolls sideways on phones.
  useEffect(() => {
    const row = tabs.current;
    const current = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !current) return;
    row.scrollLeft = current.offsetLeft - row.offsetLeft - (row.clientWidth - current.offsetWidth) / 2;
  }, [active]);
  return <PageFrame>
    <div className={css.bar}>
      <div className={css.barTop}>
        <p className={css.barTitle} data-explain="staff.title"><span className={css.barArea}>{area}</span><span aria-hidden="true"> · </span>{title}</p>
        {groups ? <nav aria-label={`${area} groups`} className={css.groups}>
          {groups.map((group) => <Link key={group.key} href={group.href} className={css.group} data-explain={group.explain}
            aria-current={group.key === activeGroup ? "true" : undefined}>
            <AdminIcon name={group.icon} size={16} />{group.label}
          </Link>)}
        </nav> : null}
      </div>
      {nav.length > 1 || !groups ? <nav ref={tabs} aria-label={`${area} sections`} className={css.tabs}>
        {nav.map((item) => <Link key={item.href} href={item.href} className={css.tab} data-explain={item.explain}
          aria-current={item.href === active ? "page" : undefined}>
          {item.icon ? <AdminIcon name={item.icon} size={16} /> : null}{item.label}
        </Link>)}
      </nav> : null}
    </div>
    <div className={css.stack}>{children}</div>
  </PageFrame>;
}

function StaffField({ id, label: name, required, explain, children }: { id: string; label: string; required?: boolean; explain?: string; children: ReactNode }) {
  return <div className={css.field} data-explain={explain}>
    <label className={surface.label} htmlFor={id}>{name}{required ? <span className={css.required} aria-hidden="true"> *</span> : null}</label>
    {children}
  </div>;
}

type Option = { value: string; label: string };
export function Select({ label: name, options, explain, ...props }: Omit<ComponentProps<"select">, "id" | "children"> & {
  label: string; options: Option[]; explain?: string;
}) {
  const id = useId();
  return <StaffField id={id} label={name} required={props.required} explain={explain}>
    <select {...props} id={id} className={surface.select}>
      {options.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
    </select>
  </StaffField>;
}

/** Searchable stand-in for Select when the list is long (programmes). */
export function ComboSelect({ label: name, options, value, onChange, required, emptyLabel, listLabel, explain }: {
  label: string; options: Option[]; value: string; onChange: (value: string) => void;
  required?: boolean; emptyLabel?: string; listLabel?: string; explain?: string;
}) {
  const id = useId();
  return <StaffField id={id} label={name} required={required} explain={explain}>
    <OptionCombobox id={id} options={options} value={value} onChange={onChange} required={required}
      emptyLabel={emptyLabel} clearable={!required} listLabel={listLabel ?? name}
      placeholder={`Type to search ${(listLabel ?? name).toLowerCase()}`} />
  </StaffField>;
}

export function Input({ label: name, explain, ...props }: Omit<ComponentProps<"input">, "id"> & { label: string; explain?: string }) {
  const id = useId();
  return <StaffField id={id} label={name} required={props.required} explain={explain}>
    <input {...props} id={id} className={surface.input} />
  </StaffField>;
}

export function Textarea({ label: name, explain, ...props }: Omit<ComponentProps<"textarea">, "id"> & { label: string; explain?: string }) {
  const id = useId();
  return <StaffField id={id} label={name} required={props.required} explain={explain}>
    <textarea {...props} id={id} className={surface.textarea} />
  </StaffField>;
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

type LoadState = { busy: boolean; error?: string; reload: () => void };
/**
 * One loading or error line per card. `also` lists side loads (for example the programme
 * choices next to a table): their errors share the single line, and Try again reloads
 * every load that failed. Only the main load shows the loading skeleton.
 */
export function LoadFeedback({ busy, error, reload, also = [] }: LoadState & { also?: LoadState[] }) {
  const failed = [{ busy, error, reload }, ...also].filter((load) => load.error);
  if (failed.length) return <div className={css.feedback}><p className={surface.error} role="alert">{failed[0].error}</p>
    <button className={small} data-explain="staff.retry" onClick={() => failed.forEach((load) => load.reload())}>Try again</button></div>;
  if (busy) return <Skeleton label="Loading…" variant="lines" count={4} />;
  return null;
}

type Column<T> = { label: string; cell: (item: T) => ReactNode; nowrap?: boolean; width?: string; explain?: string };
/**
 * Table as divided rows. On phones each row becomes a block with the column name next to every value, so nothing
 * hides off screen. That layout drops the table meaning for screen readers, so the roles are written out.
 */
/** `onOpen` makes the whole row clickable. Keep a link or button in the row for keyboard users. */
export function StaffList<T>({ name, items, rowKey, columns, empty, onOpen }: {
  name: string; items: T[]; rowKey: (item: T) => string; columns: Column<T>[]; empty: string; onOpen?: (item: T) => void;
}) {
  if (!items.length) return <Empty><p>{empty}</p></Empty>;
  return <div className={css.scroller} tabIndex={0} role="region" aria-label={name}>
    <table className={css.table} role="table">
      <caption className={surface.srOnly}>{name}</caption>
      <thead role="rowgroup"><tr role="row">{columns.map((column) => <th key={column.label} scope="col" role="columnheader" data-explain={column.explain} style={column.width ? { minWidth: column.width } : undefined}>
        {column.label}</th>)}</tr></thead>
      <tbody role="rowgroup">{items.map((item, row) => <tr key={rowKey(item)} role="row" style={{ ["--i" as string]: Math.min(row, 12) }}
        className={onOpen ? css.openRow : undefined} onClick={onOpen ? (event) => openFromRow(event, () => onOpen(item)) : undefined}>
        {columns.map((column, index) => index === 0
          ? <th key={column.label} scope="row" role="rowheader" data-explain={column.explain}>{column.cell(item)}</th>
          : <td key={column.label} role="cell" data-label={column.label} data-explain={column.explain} className={column.nowrap ? css.nowrap : undefined}>{column.cell(item)}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

/** Who decided a request and when, or "Waiting". */
export function Decided({ reviewer_name, reviewed_at }: { reviewer_name?: string; reviewed_at?: string }) {
  if (!reviewed_at) return <span className={surface.muted}>Waiting</span>;
  return <>{reviewer_name ?? "An administrator"}<br /><span className={surface.muted}><DateTime value={reviewed_at} /></span></>;
}

export function Pagination({ value, onPage }: { value: Page<unknown>["pagination"]; onPage: (page: number) => void }) {
  const { page, total, has_more } = value;
  if (page <= 1 && !has_more) return null;
  return <div className={css.pagination} data-explain="staff.pagination">
    <button type="button" className={small} data-explain="staff.page-prev" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
    <p role="status">Page {page}{total !== undefined ? ` · ${total} total` : ""}</p>
    <button type="button" className={small} data-explain="staff.page-next" disabled={!has_more || page >= 500} onClick={() => onPage(page + 1)}>Next</button>
  </div>;
}

export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const backdrop = useBackdropClose(onClose);
  useEffect(() => {
    const dialog = ref.current;
    const trigger = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  return <dialog ref={ref} className={drawer.dialog} aria-labelledby={heading} {...backdrop}
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <div className={drawer.panel} data-explain="staff.drawer">
      <div className={drawer.top}><h2 id={heading} className={drawer.title}>{title}</h2>
        <button type="button" className={drawer.close} data-explain="staff.drawer-close" onClick={onClose} aria-label="Close panel">
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none"
            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
      <div className={`${drawer.scroll} ${css.drawerBody}`}>{children}</div>
    </div>
  </dialog>;
}

export function formText(data: FormData, key: string) {
  return String(data.get(key) ?? "").trim();
}

export function MutationForm({ children, action, reason = "required", reasonLength = [1, 2000], confirm, submit, onSuccess, onError, onStale, explain }: {
  /** Key of the focus mode text of the save button. */
  explain?: string;
  children?: ReactNode; action: string; reason?: "required" | "optional" | "none"; reasonLength?: [number, number]; confirm?: boolean;
  submit: (data: FormData, reason: string) => Promise<unknown>;
  onSuccess: () => void; onError?: (error: unknown) => string;
  /** Someone else saved first: reload the list behind the form so that opening the entry again shows their version. */
  onStale?: () => void;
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
      if (onStale && error instanceof ApiError && error.code === "stale_edit") onStale();
      setFailure(onError ? onError(error) : error instanceof FormError ? error.message : staffError(error));
    } finally {
      setPending(false);
    }
  }

  return <form className={css.form} onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (reason === "required" && !formText(data, "reason")) {
      setFailure("Enter a reason.");
      event.currentTarget.querySelector<HTMLElement>('[name="reason"]')?.focus();
      return;
    }
    const written = formText(data, "reason");
    if (written && (written.length < reasonLength[0] || written.length > reasonLength[1])) {
      setFailure(`Enter a reason of ${reasonLength[0]} to ${reasonLength[1]} characters.`);
      event.currentTarget.querySelector<HTMLElement>('[name="reason"]')?.focus();
      return;
    }
    if (confirm) {
      setFailure("");
      setConfirmation(data);
    } else void save(data);
  }}>
    <fieldset className={css.fields} disabled={pending || !!confirmation}>
      {children}
      {reason !== "none" && <Textarea label="Reason" name="reason" explain="staff.reason" required={reason === "required"} minLength={reasonLength[0]} maxLength={reasonLength[1]} />}
    </fieldset>
    {failure && <p className={surface.error} role="alert">{failure}</p>}
    {confirmation ? <div className={css.confirm} data-explain="staff.confirm-box">
      <p>Confirm this action to continue.</p>
      <div className={css.buttons}>
        <button ref={confirmButton} className={primary} type="button" data-explain="staff.confirm" disabled={pending} onClick={() => void save(confirmation)}>
          {pending ? "Saving…" : `Confirm ${action.toLowerCase()}`}
        </button>
        <button className={secondary} type="button" data-explain="staff.confirm-cancel" disabled={pending} onClick={() => {
          setConfirmation(undefined);
          requestAnimationFrame(() => submitButton.current?.focus());
        }}>Cancel</button>
      </div>
    </div> : <div><button ref={submitButton} className={primary} data-explain={explain ?? "staff.submit"} disabled={pending}>{pending ? "Saving…" : action}</button></div>}
  </form>;
}

export class FormError extends Error {}
