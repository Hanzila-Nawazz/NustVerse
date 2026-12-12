"use client";

import Link from "next/link";
import { useState } from "react";
import {
  staffApi, type Setting, type SettingValue, type Stats, type SupportCategory, type SupportRequest, type SupportStatus,
} from "@/lib/staffApi";
import { AdminCatalogue } from "./AdminCatalogue";
import { AdminUsers } from "./AdminUsers";
import { adminSections, type AdminSection } from "./adminSections";
import { ResourceQueue } from "./Review";
import {
  DateTime, Drawer, FormError, Input, LoadFeedback, MutationForm, Pagination, Select,
  StaffGate, StaffLayout, StaffList, Status, Textarea, formText, label, secondary, useLoad,
} from "./StaffUi";
import { catalogueChoices, uuidPattern } from "./catalogueChoices";
import css from "./Staff.module.css";

export function Admin({ section }: { section: AdminSection }) {
  const active = adminSections.find((item) => item.key === section)!;
  return <StaffGate area="admin">
    <StaffLayout title={active.label} area="Administration" active={active.href} nav={adminSections}>
      <AdminScreen key={section} section={section} title={active.label} />
    </StaffLayout>
  </StaffGate>;
}

function AdminScreen({ section, title }: { section: AdminSection; title: string }) {
  switch (section) {
    case "overview": return <Overview />;
    case "users": return <AdminUsers />;
    case "support": return <SupportRequests />;
    case "escalated": return <ResourceQueue escalatedOnly />;
    case "hidden": return <HiddenResources />;
    case "audit": return <AuditLog />;
    case "settings": return <Settings />;
    case "no-result-queries": return <NoResultQueries />;
    default: return <AdminCatalogue section={section} title={title} />;
  }
}

const statLabels: Record<Exclude<keyof Stats, "top_no_result_searches">, string> = {
  total_users: "Total users", verified_active_users: "Verified active users", suspended_users: "Suspended users",
  published_resources: "Published resources", pending_review_resources: "Pending resource reviews",
  hidden_resources: "Hidden resources", check_failed_resources: "Failed checks",
  pending_support_requests: "Pending support requests", pending_catalogue_moderator: "Catalogue requests for moderators",
  pending_catalogue_admin: "Catalogue requests for administrators",
};
function Overview() {
  const stats = useLoad("stats", staffApi.stats);
  return <>
    <LoadFeedback {...stats} />
    {stats.data && <dl className={css.tiles}>{(Object.keys(statLabels) as (keyof typeof statLabels)[]).map((key) => (
      <div className={css.panel} key={key}><dt>{statLabels[key]}</dt><dd>{stats.data?.[key].toLocaleString("en-PK")}</dd></div>
    ))}</dl>}
    <div className={css.panel}><Link href="/review/catalogue">Review catalogue requests</Link></div>
  </>;
}

function HiddenResources() {
  const [page, setPage] = useState(1);
  const list = useLoad(page, (signal) => staffApi.hidden(page, signal));
  return <>
    <LoadFeedback {...list} />
    {list.data && <>
      <StaffList name="Hidden resources" items={list.data.items} rowKey={(row) => row.id} empty="No hidden resources."
        columns={[
          { label: "Resource", cell: (row) => <Link href={`/review/${row.id}`}>{row.title}</Link> },
          { label: "Course", cell: (row) => row.course_code },
          { label: "Updated", cell: (row) => <DateTime value={row.updated_at} /> },
        ]} />
      <Pagination value={list.data.pagination} onPage={setPage} />
    </>}
  </>;
}

function AuditLog() {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ actor_id: "", entity_id: "", entity_type: "", action: "" });
  const list = useLoad(JSON.stringify([page, filters]), (signal) => staffApi.audit({ page, ...filters }, signal));
  return <>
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
      <Input label="Entity type" name="entity_type" maxLength={100} />
      <Input label="Action" name="action" maxLength={100} />
      <button className={secondary}>Apply filters</button>
      <button className={secondary} type="reset" onClick={() => {
        setFilters({ actor_id: "", entity_id: "", entity_type: "", action: "" }); setPage(1);
      }}>Clear filters</button>
    </form>
    <LoadFeedback {...list} />
    {list.data && <>
      <StaffList name="Audit logs" items={list.data.items} rowKey={(row) => row.id} empty="No audit events match your filters."
        columns={[
          { label: "Action", cell: (row) => label(row.action) },
          { label: "Actor", cell: (row) => row.actor_name || row.actor_id || "System" },
          { label: "Entity", cell: (row) => <details><summary>{label(row.entity_type)}</summary><p>{row.entity_id}</p></details> },
          { label: "Reason", cell: (row) => row.reason ?? "None recorded" },
          { label: "When", cell: (row) => <DateTime value={row.created_at} /> },
          { label: "Details", cell: (row) => Object.keys(row.details).length > 0 ? <details>
            <summary>View details</summary><dl className={css.meta}>{Object.entries(row.details).map(([key, value]) => (
              <div key={key}><dt>{label(key)}</dt><dd>{JSON.stringify(value)}</dd></div>
            ))}</dl>
          </details> : "None" },
        ]} />
      <Pagination value={list.data.pagination} onPage={setPage} />
    </>}
  </>;
}

function NoResultQueries() {
  const [page, setPage] = useState(1);
  const list = useLoad(page, (signal) => staffApi.noResults(page, signal));
  return <>
    <LoadFeedback {...list} />
    {list.data && <>
      <StaffList name="No-result search queries" items={list.data.items} rowKey={(row) => row.query} empty="No empty search activity has been recorded."
        columns={[
          { label: "Query", cell: (row) => row.query },
          { label: "Occurrences", cell: (row) => row.hit_count },
          { label: "Last searched", cell: (row) => <DateTime value={row.last_seen} /> },
        ]} />
      <Pagination value={list.data.pagination} onPage={setPage} />
    </>}
  </>;
}

const categories: SupportCategory[] = ["batch_correction", "school_change", "account_issue", "feedback", "other"];
const statuses: SupportStatus[] = ["pending", "approved", "rejected"];
function SupportRequests() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<SupportStatus | "">("pending");
  const [category, setCategory] = useState<SupportCategory | "">("");
  const [selected, setSelected] = useState<SupportRequest>();
  const [notice, setNotice] = useState("");
  const list = useLoad(`${page}:${status}:${category}`, (signal) => staffApi.support({
    page, status: status || undefined, category: category || undefined,
  }, signal));
  return <>
    <div className={css.toolbar}>
      <Select label="Status" value={status} options={[{ value: "", label: "All statuses" }, ...statuses.map((value) => ({ value, label: label(value) }))]}
        onChange={(event) => { setStatus(event.target.value as SupportStatus | ""); setPage(1); }} />
      <Select label="Category" value={category} options={[{ value: "", label: "All categories" }, ...categories.map((value) => ({ value, label: label(value) }))]}
        onChange={(event) => { setCategory(event.target.value as SupportCategory | ""); setPage(1); }} />
    </div>
    {notice && <p role="status">{notice}</p>}
    <LoadFeedback {...list} />
    {list.data && <>
      <StaffList name="Support requests" items={list.data.items} rowKey={(row) => row.id} empty="No support requests match these filters."
        columns={[
          { label: "Request", cell: (row) => label(row.category) },
          { label: "Requester", cell: (row) => row.requester_name },
          { label: "Status", cell: (row) => <Status value={row.status} /> },
          { label: "Submitted", cell: (row) => <DateTime value={row.created_at} /> },
          { label: "Action", cell: (row) => <button className={secondary} onClick={() => setSelected(row)}>{row.status === "pending" ? "Review" : "View"}</button> },
        ]} />
      <Pagination value={list.data.pagination} onPage={setPage} />
    </>}
    {selected && <SupportReview row={selected} onClose={() => setSelected(undefined)} onSuccess={() => {
      setSelected(undefined); setNotice("Support decision saved."); list.reload();
    }} />}
  </>;
}

function SupportReview({ row, onClose, onSuccess }: { row: SupportRequest; onClose: () => void; onSuccess: () => void }) {
  const [decision, setDecision] = useState("approve");
  const schools = useLoad(row.id, (signal) => row.requested_school_id
    ? catalogueChoices("schools", signal, { include_inactive: true }) : Promise.resolve([]));
  return <Drawer title={label(row.category)} onClose={onClose}>
    <div className={css.panel}>
      <Status value={row.status} />
      <p>{row.requester_name} · {row.requester_email}</p>
      <p>{row.reason}</p>
      {row.requested_year && <p>Requested admission year {row.requested_year}</p>}
      {row.requested_school_id && <p>Requested school {schools.data?.find((school) => school.value === row.requested_school_id)?.label ?? row.requested_school_id}</p>}
      {row.review_reason && <p>Review reason · {row.review_reason}</p>}
    </div>
    {row.status === "pending" && <MutationForm action="Save support decision" confirm={decision === "reject"} onSuccess={onSuccess}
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
function Settings() {
  const [selected, setSelected] = useState<Setting>();
  const [notice, setNotice] = useState("");
  const list = useLoad("settings", staffApi.settings);
  return <>
    {notice && <p role="status">{notice}</p>}
    <LoadFeedback {...list} />
    {list.data && <StaffList name="Runtime settings" items={list.data.items} rowKey={(row) => row.key} empty="No runtime settings found."
      columns={[
        { label: "Setting", cell: (row) => row.key },
        { label: "Description", cell: (row) => row.description },
        { label: "Value", cell: (row) => settingText(row.value) },
        { label: "Action", cell: (row) => <button className={secondary} aria-label={`Edit ${row.key}`} onClick={() => setSelected(row)}>Edit</button> },
      ]} />}
    {selected && <SettingEditor setting={selected} onClose={() => setSelected(undefined)} onSuccess={() => {
      setSelected(undefined); setNotice("Setting saved."); list.reload();
    }} />}
  </>;
}

function SettingEditor({ setting, onClose, onSuccess }: { setting: Setting; onClose: () => void; onSuccess: () => void }) {
  const { value, value_type: type } = setting;
  const numeric = type === "integer" || type === "number";
  return <Drawer title={setting.key} onClose={onClose}>
    <p>{setting.description}</p>
    <p>Default value · {settingText(setting.default_value)}</p>
    <MutationForm action="Save setting" onSuccess={onSuccess}
      submit={(data, reason) => {
        const text = formText(data, "value");
        if (!text && type !== "enum_list") throw new FormError("Enter a value.");
        const next = type === "enum_list" ? data.getAll("value").map(String)
          : numeric ? Number(text) : type === "boolean" ? text === "true" : text;
        return staffApi.saveSetting(setting.key, next, reason);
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
  </Drawer>;
}
