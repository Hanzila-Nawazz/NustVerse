"use client";

import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { can, canSeeSection } from "@/lib/permissions";
import { usePermissions } from "@/lib/staffSession";
import { AdminIcon, type AdminIconName } from "@/components/admin/AdminIcon";
import { CountUp } from "@/components/motion/CountUp";
import { listCatalogue } from "@/lib/catalogue";
import type { Catalogue } from "@/lib/api-types";
import {
  allStaffPages, staffApi, type Setting, type SettingValue, type SupportCategory, type SupportRequest, type SupportStatus,
} from "@/lib/staffApi";
import { AdminCatalogue } from "./AdminCatalogue";
import { AdminRoles } from "./AdminRoles";
import { AdminUsers } from "./AdminUsers";
import { SuspensionRequests } from "./Accounts";
import { adminGroups, adminSections, groupExtras, type AdminSection } from "./adminSections";
import { ResourceQueue } from "./Review";
import {
  DateTime, Decided, Drawer, Empty, FormError, Input, LoadFeedback, MutationForm, Pagination, Select,
  StaffCard, StaffGate, StaffLayout, StaffList, Status, Textarea, formText, label, small, useLoad,
} from "./StaffUi";
import { catalogueChoices, uuidPattern } from "./catalogueChoices";
import { ClearFilters } from "./ClearFilters";
import { surface } from "@/components/surface/Surface";
import css from "./Staff.module.css";

export function Admin({ section }: { section: AdminSection }) {
  const permissions = usePermissions();
  const active = adminSections.find((item) => item.key === section)!;
  // Custom-role holders see only the sections their permissions allow; built-in admins see everything.
  const visible = adminSections.filter((item) => canSeeSection(permissions, item.key));
  const groups = adminGroups.filter((group) => visible.some((item) => item.group === group.key))
    .map((group) => ({ ...group, href: visible.find((item) => item.group === group.key)!.href }));
  const extras = can(permissions, "review") ? groupExtras[active.group] ?? [] : [];
  const nav = [...visible.filter((item) => item.group === active.group), ...extras];
  const allowed = canSeeSection(permissions, section);
  return <StaffGate area="admin">
    <StaffLayout title={active.label} area="Administration" active={active.href} nav={nav} groups={groups} activeGroup={active.group}>
      {allowed ? <AdminScreen key={section} section={section} title={active.label} icon={active.icon} />
        : <NoSectionAccess first={section === "overview" ? visible[0]?.href : undefined} title={active.label} />}
    </StaffLayout>
  </StaffGate>;
}

/** Shown for a section outside the user's permissions. The overview forwards to the first allowed section. */
function NoSectionAccess({ first, title }: { first?: string; title: string }) {
  const router = useRouter();
  useEffect(() => { if (first) router.replace(first); }, [first, router]);
  return <StaffCard icon="lock" title={title} sub="Restricted">
    <Empty>{first ? <p className={surface.muted} role="status">Opening your sections…</p>
      : <><h2>You do not have access</h2><p>Your role does not include this section.</p></>}</Empty>
  </StaffCard>;
}

function AdminScreen({ section, title, icon }: { section: AdminSection; title: string; icon: AdminIconName }) {
  switch (section) {
    case "overview": return <Overview />;
    case "users": return <AdminUsers />;
    case "roles": return <AdminRoles />;
    case "support": return <SupportRequests />;
    case "suspensions": return <SuspensionRequests />;
    case "escalated": return <ResourceQueue escalatedOnly />;
    case "hidden": return <HiddenResources />;
    case "audit": return <AuditLog />;
    case "settings": return <Settings />;
    case "no-result-queries": return <NoResultQueries />;
    default: return <AdminCatalogue section={section} title={title} icon={icon} />;
  }
}

/** Active entries per catalogue section, from the cached public catalogue lists. */
const countSources: Partial<Record<AdminSection, keyof Catalogue>> = {
  campuses: "campuses", schools: "schools", programmes: "programmes", courses: "courses", offerings: "offerings",
  instructors: "instructors", terms: "terms", tags: "tags", "resource-types": "resource-types",
};

function SectionCount({ section }: { section: AdminSection }) {
  const source = countSources[section];
  const count = useLoad(section, async (signal) => {
    if (source) return (await listCatalogue(source, {}, signal)).length;
    if (section === "domains") return (await allStaffPages((page) => staffApi.catalogue("domains", { page, per_page: 100 }, signal))).length;
    return undefined;
  });
  return count.data === undefined ? null : <span className={css.sectionCount}>{count.data.toLocaleString("en-PK")}</span>;
}

function Numbers({ items }: { items: [string, number | undefined][] }) {
  return <dl className={css.numbers}>{items.map(([name, value]) => <div key={name}>
    <dt>{name}</dt><dd>{value === undefined ? "–" : <CountUp value={value} />}</dd>
  </div>)}</dl>;
}

function Overview() {
  const stats = useLoad("stats", staffApi.stats);
  const data = stats.data;
  const catalogueRequests = data ? data.pending_catalogue_moderator + data.pending_catalogue_admin : undefined;
  const attention: { href: string; label: string; count?: number; icon: AdminIconName }[] = [
    { href: "/review", label: "Resources waiting for review", count: data?.pending_review_resources, icon: "queue" },
    { href: "/admin/support", label: "Support requests", count: data?.pending_support_requests, icon: "support" },
    { href: "/admin/suspensions", label: "Suspension requests", count: data?.pending_suspension_requests, icon: "lock" },
    { href: "/review/catalogue", label: "Catalogue requests", count: catalogueRequests, icon: "inbox" },
    { href: "/admin/hidden", label: "Hidden and archived", count: data?.hidden_resources, icon: "hidden" },
  ];
  return <>
    {stats.error ? <LoadFeedback {...stats} /> : null}
    <div className={css.overview}>
      <StaffCard icon="check" title="Needs attention" sub="Open items across the platform" index={0}>
        <ul className={css.attention}>{attention.map((item) => <li key={item.href}>
          <Link className={css.attentionRow} href={item.href}>
            <span>{item.label}</span>
            <span className={css.attentionCount} data-zero={item.count === 0}>{item.count ?? "–"}</span>
            <AdminIcon name="arrow" size={16} />
          </Link>
        </li>)}</ul>
      </StaffCard>
      <StaffCard icon="users" title="People" sub="Accounts on NustVerse" index={1}>
        <Numbers items={[["Total", data?.total_users], ["Verified", data?.verified_active_users], ["Suspended", data?.suspended_users]]} />
      </StaffCard>
      <StaffCard icon="file" title="Content" sub="Resources in the archive" index={2}>
        <Numbers items={[["Published", data?.published_resources], ["Hidden or archived", data?.hidden_resources], ["Failed checks", data?.check_failed_resources]]} />
      </StaffCard>
    </div>
    <StaffCard icon="overview" title="Sections" sub="Open a section to manage it" index={3}>
      <ul className={css.sections}>{adminSections.filter((item) => item.key !== "overview").map((item) => <li key={item.key}>
        <Link className={css.sectionTile} href={item.href}>
          <span className={css.sectionIcon} aria-hidden="true"><AdminIcon name={item.icon} size={16} /></span>
          <span className={css.sectionName}>{item.label}</span>
          {item.key === "users" && data ? <span className={css.sectionCount}>{data.total_users.toLocaleString("en-PK")}</span>
            : item.key === "support" && data ? <span className={css.sectionCount}>{data.pending_support_requests} open</span>
            : <SectionCount section={item.key} />}
        </Link>
      </li>)}</ul>
    </StaffCard>
  </>;
}

function HiddenResources() {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const list = useLoad(page, (signal) => staffApi.hidden(page, signal));
  return <StaffCard icon="hidden" title="Hidden and archived" sub="Students cannot see these. Open one to restore it or remove it permanently.">
    <LoadFeedback {...list} />
    {list.data && <>
      <StaffList name="Hidden and archived resources" items={list.data.items} rowKey={(row) => row.id} empty="No hidden or archived resources."
        onOpen={(row) => router.push(`/review/${row.id}`)}
        columns={[
          { label: "Resource", cell: (row) => <Link href={`/review/${row.id}`}>{row.title}</Link> },
          { label: "Course", cell: (row) => <span className={surface.mono}>{row.course_code}</span>, nowrap: true },
          { label: "Status", cell: (row) => <Status value={row.status} />, nowrap: true },
          { label: "Updated", cell: (row) => <DateTime value={row.updated_at} />, nowrap: true },
        ]} />
      <Pagination value={list.data.pagination} onPage={setPage} />
    </>}
  </StaffCard>;
}

// Every entity type the API writes to the audit log.
const auditTypes = ["resource", "catalogue_request", "support_request", "user", "role", "app_setting", "course", "courses",
  "course_offering", "instructor", "instructors", "term", "resource_types", "schools", "programmes", "campuses", "allowed_email_domains"];
function AuditLog() {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ actor_id: "", entity_id: "", entity_type: "", action: "" });
  const list = useLoad(JSON.stringify([page, filters]), (signal) => staffApi.audit({ page, ...filters }, signal));
  return <StaffCard icon="audit" title="Audit logs" sub="Every staff action, newest first">
    <form className={css.toolbar} onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      setFilters({
        actor_id: formText(data, "actor_id"), entity_id: formText(data, "entity_id"),
        entity_type: formText(data, "entity_type"), action: formText(data, "action"),
      });
      setPage(1);
    }}>
      <Input label="Actor ID" name="actor_id" pattern={uuidPattern} />
      <Input label="Entity ID" name="entity_id" pattern={uuidPattern} />
      <Select label="Type" name="entity_type" defaultValue="" options={[{ value: "", label: "All types" },
        ...auditTypes.map((value) => ({ value, label: label(value) }))]} />
      <Input label="Action" name="action" maxLength={100} />
      <button className={small}>Apply filters</button>
      <button className={small} type="reset" onClick={() => {
        setFilters({ actor_id: "", entity_id: "", entity_type: "", action: "" }); setPage(1);
      }}>Clear</button>
    </form>
    <LoadFeedback {...list} />
    {list.data && <>
      <StaffList name="Audit logs" items={list.data.items} rowKey={(row) => row.id} empty="No audit events match your filters."
        columns={[
          { label: "Action", cell: (row) => label(row.action) },
          { label: "Actor", cell: (row) => row.actor_name || row.actor_id || "System" },
          { label: "Entity", cell: (row) => <>{row.entity_type === "resource" && row.entity_name
            ? <Link href={`/review/${row.entity_id}`}>{row.entity_name}</Link> : row.entity_name ?? <span className={surface.mono}>{row.entity_id}</span>}
            <br /><span className={surface.muted}>{label(row.entity_type)}</span></>, width: "14rem" },
          { label: "Reason", cell: (row) => row.reason ?? "None recorded", width: "12rem" },
          { label: "When", cell: (row) => <DateTime value={row.created_at} />, nowrap: true },
          { label: "Details", cell: (row) => Object.keys(row.details).length > 0 ? <details>
            <summary>View details</summary><dl className={css.meta}>{Object.entries(row.details).map(([key, value]) => (
              <div key={key}><dt>{label(key)}</dt><dd>{JSON.stringify(value)}</dd></div>
            ))}</dl>
          </details> : "None" },
        ]} />
      <Pagination value={list.data.pagination} onPage={setPage} />
    </>}
  </StaffCard>;
}

function NoResultQueries() {
  const [page, setPage] = useState(1);
  const list = useLoad(page, (signal) => staffApi.noResults(page, signal));
  return <StaffCard icon="search" title="No-result search queries" sub="Searches that found nothing, a hint for missing courses">
    <LoadFeedback {...list} />
    {list.data && <>
      <StaffList name="No-result search queries" items={list.data.items} rowKey={(row) => row.query} empty="No empty search activity has been recorded."
        columns={[
          { label: "Query", cell: (row) => row.query },
          { label: "Occurrences", cell: (row) => <span className={surface.mono}>{row.hit_count}</span>, nowrap: true },
          { label: "Last searched", cell: (row) => <DateTime value={row.last_seen} />, nowrap: true },
        ]} />
      <Pagination value={list.data.pagination} onPage={setPage} />
    </>}
  </StaffCard>;
}

const categories: SupportCategory[] = ["batch_correction", "school_change", "account_issue", "feedback", "other"];
const statuses: SupportStatus[] = ["pending", "approved", "rejected"];
function SupportRequests() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<SupportStatus | "">("");
  const [category, setCategory] = useState<SupportCategory | "">("");
  const [selected, setSelected] = useState<SupportRequest>();
  const [notice, setNotice] = useState("");
  const list = useLoad(`${page}:${status}:${category}`, (signal) => staffApi.support({
    page, status: status || undefined, category: category || undefined,
  }, signal));
  return <StaffCard icon="support" title="Support requests" sub="Waiting requests first, then decided ones, newest first">
    <div className={css.toolbar}>
      <Select label="Status" value={status} options={[{ value: "", label: "All statuses" }, ...statuses.map((value) => ({ value, label: label(value) }))]}
        onChange={(event) => { setStatus(event.target.value as SupportStatus | ""); setPage(1); }} />
      <Select label="Category" value={category} options={[{ value: "", label: "All categories" }, ...categories.map((value) => ({ value, label: label(value) }))]}
        onChange={(event) => { setCategory(event.target.value as SupportCategory | ""); setPage(1); }} />
      <ClearFilters show={!!status || !!category}
        onClear={() => { setStatus(""); setCategory(""); setPage(1); }} />
    </div>
    {notice && <p className={surface.note} role="status">{notice}</p>}
    <LoadFeedback {...list} />
    {list.data && <>
      <StaffList name="Support requests" items={list.data.items} rowKey={(row) => row.id} empty="No support requests match these filters." onOpen={setSelected}
        columns={[
          { label: "Request", cell: (row) => label(row.category) },
          { label: "Requester", cell: (row) => row.requester_name },
          { label: "Status", cell: (row) => <Status value={row.status} />, nowrap: true },
          { label: "Submitted", cell: (row) => <DateTime value={row.created_at} />, nowrap: true },
          { label: "Decided", cell: (row) => <Decided {...row} /> },
          { label: "Action", cell: (row) => <button className={small} onClick={() => setSelected(row)}>{row.status === "pending" ? "Review" : "View"}</button>, nowrap: true },
        ]} />
      <Pagination value={list.data.pagination} onPage={setPage} />
    </>}
    {selected && <SupportReview row={selected} onClose={() => setSelected(undefined)} onSuccess={() => {
      setSelected(undefined); setNotice("Support decision saved."); list.reload();
    }} />}
  </StaffCard>;
}

function SupportReview({ row, onClose, onSuccess }: { row: SupportRequest; onClose: () => void; onSuccess: () => void }) {
  const [decision, setDecision] = useState("approve");
  const canDecide = can(usePermissions(), "users", "edit");
  const schools = useLoad(row.id, (signal) => row.requested_school_id
    ? catalogueChoices("schools", signal, { include_inactive: true }) : Promise.resolve([]));
  return <Drawer title={label(row.category)} onClose={onClose}>
    <dl className={css.meta}>
      <div><dt>Status</dt><dd><Status value={row.status} /></dd></div>
      <div><dt>Requester</dt><dd>{row.requester_name}<br /><span className={surface.muted}>{row.requester_email}</span></dd></div>
      <div><dt>Reason</dt><dd>{row.reason}</dd></div>
      {row.requested_year && <div><dt>Admission year</dt><dd>{row.requested_year}</dd></div>}
      {row.requested_school_id && <div><dt>Requested school</dt><dd>{schools.data?.find((school) => school.value === row.requested_school_id)?.label ?? row.requested_school_id}</dd></div>}
      {row.reviewed_at && <div><dt>Decided</dt><dd><Decided {...row} /></dd></div>}
      {row.review_reason && <div><dt>Review reason</dt><dd>{row.review_reason}</dd></div>}
    </dl>
    {row.status === "pending" && canDecide && <MutationForm action="Save support decision" confirm={decision === "reject"} onSuccess={onSuccess}
      submit={(_, reason) => staffApi.reviewSupport(row.id, decision === "approve", reason)}>
      <Select label="Decision" value={decision} onChange={(event) => setDecision(event.target.value)}
        options={[{ value: "approve", label: "Approve" }, { value: "reject", label: "Reject" }]} />
    </MutationForm>}
  </Drawer>;
}

function settingText(value: SettingValue) {
  if (Array.isArray(value)) return value.join(", ") || "None";
  if (typeof value === "boolean") return value ? "Enabled" : "Disabled";
  return String(value);
}

/** Lets long keys wrap only after dots and underscores. */
function SettingKey({ value }: { value: string }) {
  return <p className={css.settingKey}>{value.split(/(?<=[._])/).map((part, index) => <Fragment key={index}>{part}<wbr /></Fragment>)}</p>;
}

const settingGroupNames: Record<string, string> = {
  accounts: "Account flags", auth: "Sign-in and verification", checks: "File checks", content: "Content checks", content_checks: "Content checks",
  uploads: "Uploads", upload: "Uploads", search: "Search", notifications: "Notifications", email: "Email",
  moderation: "Moderation", downloads: "Downloads", platform: "Platform",
};

function Settings() {
  const [editing, setEditing] = useState<string>();
  const canEdit = can(usePermissions(), "settings", "edit");
  const [notice, setNotice] = useState("");
  const list = useLoad("settings", staffApi.settings);
  const groups = new Map<string, Setting[]>();
  for (const row of list.data?.items ?? []) {
    const prefix = row.key.includes(".") ? row.key.split(".")[0] : "general";
    groups.set(prefix, [...groups.get(prefix) ?? [], row]);
  }
  return <StaffCard icon="settings" title="Runtime settings" sub="Changes apply without a redeploy and are written to the audit log">
    {notice && <p className={surface.note} role="status">{notice}</p>}
    <LoadFeedback {...list} />
    {list.data && !list.data.items.length ? <Empty><p>No runtime settings found.</p></Empty> : null}
    {[...groups].map(([prefix, rows]) => <section key={prefix} className={css.settingGroup} aria-label={settingGroupNames[prefix] ?? label(prefix)}>
      <h3>{settingGroupNames[prefix] ?? label(prefix)}</h3>
      <ul className={css.settings}>{rows.map((row) => <li key={row.key} className={css.setting}>
        <div className={css.settingText}>
          <p className={css.settingDescription}>{row.description}</p>
          <SettingKey value={row.key} />
        </div>
        <span className={css.settingValue} data-template={row.value_type === "template"}
          title={row.value_type === "template" ? settingText(row.value) : undefined}>{settingText(row.value)}</span>
        {canEdit && <button type="button" className={small} aria-expanded={editing === row.key}
          aria-label={`${editing === row.key ? "Close editor for" : "Edit"} ${row.key}`}
          onClick={() => setEditing(editing === row.key ? undefined : row.key)}>{editing === row.key ? "Close" : "Edit"}</button>}
        {canEdit && editing === row.key && <div className={css.settingEditor}>
          <SettingEditor setting={row} onStale={list.reload} onSuccess={() => {
            setEditing(undefined); setNotice(`Saved ${row.key}.`); list.reload();
          }} />
        </div>}
      </li>)}</ul>
    </section>)}
  </StaffCard>;
}

function SettingEditor({ setting, onSuccess, onStale }: { setting: Setting; onSuccess: () => void; onStale: () => void }) {
  // Kept from when the editor was opened: the list behind it can reload meanwhile.
  const [seen] = useState(setting.value);
  const { value, value_type: type } = setting;
  const numeric = type === "integer" || type === "number";
  return <>
    <p>Default value: {settingText(setting.default_value)}</p>
    <MutationForm action="Save setting" onSuccess={onSuccess} onStale={onStale}
      submit={(data, reason) => {
        const text = formText(data, "value");
        if (!text && type !== "enum_list") throw new FormError("Enter a value.");
        const next = type === "enum_list" ? data.getAll("value").map(String)
          : numeric ? Number(text) : type === "boolean" ? text === "true" : text;
        return staffApi.saveSetting(setting.key, next, seen, reason);
      }}>
      {type === "boolean" ? <Select name="value" label="Value" defaultValue={String(value)}
        options={[{ value: "true", label: "Enabled" }, { value: "false", label: "Disabled" }]} />
        : type === "enum_list" ? <fieldset className={css.panel}><legend>Values</legend>
          {setting.allowed_values?.map((option) => <label key={option}>
            <input type="checkbox" name="value" value={option} defaultChecked={Array.isArray(value) && value.includes(option)} /> {option}
          </label>)}
        </fieldset>
          : type === "template" ? <Textarea label="Value" name="value" defaultValue={String(value)} maxLength={4000} required />
            : <Input label="Value" name="value" type={numeric ? "number" : "text"} step={type === "number" ? "any" : undefined}
              min={setting.min_value} max={setting.max_value} maxLength={numeric ? undefined : 4000} defaultValue={String(value)} required />}
    </MutationForm>
  </>;
}
