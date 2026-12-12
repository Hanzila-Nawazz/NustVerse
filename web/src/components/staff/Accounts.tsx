"use client";

import Link from "next/link";
import { useState } from "react";
import { hasStaffAccess, staffApi, type FlaggedAccount, type SupportStatus, type SuspensionRequest } from "@/lib/staffApi";
import { can } from "@/lib/permissions";
import { useSession } from "@/lib/session";
import { useAllowed, usePermissions, useStaffSession } from "@/lib/staffSession";
import { StatusDot, surface } from "@/components/surface/Surface";
import { ClearFilters } from "./ClearFilters";
import {
  DateTime, Decided, Drawer, LoadFeedback, MutationForm, Pagination, Select, StaffCard, StaffList, Status, label, small, useLoad,
} from "./StaffUi";
import css from "./Staff.module.css";

function count(value: number, one: string, many: string) {
  return `${value} ${value === 1 ? one : many}`;
}

/** Why the account is listed: each limit it reached, or the plain count when it did not. */
function Reasons({ account }: { account: FlaggedAccount }) {
  const held = count(account.held_uploads, "held upload", "held uploads");
  const reports = `reported by ${count(account.report_count, "student", "students")}`;
  return <div className={css.dots}>
    {account.held_uploads > 0 && <StatusDot tone={account.held_uploads >= account.held_upload_limit ? "danger" : "neutral"} explain="accounts.held">{held}</StatusDot>}
    {account.report_count > 0 && <StatusDot tone={account.report_count >= account.report_limit ? "danger" : "neutral"} explain="accounts.reports">{reports}</StatusDot>}
  </div>;
}

/** Accounts over a limit. A moderator asks for a suspension; an administrator can suspend at once. */
export function FlaggedAccounts() {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<FlaggedAccount>();
  const [notice, setNotice] = useState("");
  const list = useLoad(page, (signal) => staffApi.flaggedAccounts(page, signal));
  return <StaffCard icon="users" title="Flagged accounts" explain="accounts.list"
    sub="Accounts with too many held uploads or reports. Nobody is suspended automatically.">
    {notice && <p className={surface.note} role="status">{notice}</p>}
    <LoadFeedback {...list} />
    {list.data && <>
      <StaffList name="Flagged accounts" items={list.data.items} rowKey={(row) => row.id} onOpen={setSelected}
        empty="No account is over a limit." columns={[
          { label: "Student", explain: "accounts.student", cell: (row) => <>{row.display_name}<br />
            <span className={surface.muted}>{[row.programme_name, row.admission_year && `Batch ${row.admission_year}`].filter(Boolean).join(" · ")}</span></> },
          { label: "Reason", explain: "accounts.reason", cell: (row) => <Reasons account={row} /> },
          { label: "Latest", explain: "accounts.latest", cell: (row) => <DateTime value={row.last_flagged_at} />, nowrap: true },
          { label: "Request", explain: "accounts.request", cell: (row) => row.has_pending_request
            ? <StatusDot tone="warning">Waiting for an administrator</StatusDot> : <span className={surface.muted}>None</span> },
          { label: "Action", explain: "accounts.open", cell: (row) => <button className={small} aria-label={`Open ${row.display_name}`} onClick={() => setSelected(row)}>Open</button>, nowrap: true },
        ]} />
      <Pagination value={list.data.pagination} onPage={setPage} />
    </>}
    {selected && <AccountReview account={selected} onClose={() => setSelected(undefined)} onSuccess={(text) => {
      setSelected(undefined); setNotice(text); list.reload();
    }} />}
  </StaffCard>;
}

function AccountReview({ account, onClose, onSuccess }: { account: FlaggedAccount; onClose: () => void; onSuccess: (notice: string) => void }) {
  const { profile } = useStaffSession();
  const admin = hasStaffAccess(profile, "admin");
  const canSuspend = can(usePermissions(), "users", "edit") && admin;
  const canAsk = useAllowed("review", "edit");
  return <Drawer title={account.display_name} onClose={onClose}>
    <p className={surface.muted} data-explain="accounts.limits">Over the last {count(account.flag_days, "day", "days")}. The limits are {count(account.held_upload_limit, "held upload", "held uploads")} and
      reports from {count(account.report_limit, "student", "students")}. An upload that a reviewer published and a report that a reviewer dismissed do not count.</p>
    <dl className={css.meta}>
      <div data-explain="accounts.held"><dt>Held uploads</dt><dd>{account.held_uploads}</dd></div>
      <div data-explain="accounts.reports"><dt>Students who reported</dt><dd>{account.report_count}</dd></div>
    </dl>
    <h3 className={css.subhead}>{admin ? "Uploads that count" : "Uploads that count, in your programmes"}</h3>
    <ul className={css.reports} data-explain="accounts.uploads">{account.resources.map((item) => <li key={item.id}>
      <Link href={`/review/${item.id}`}>{item.title}</Link>
      <div className={css.dots}><Status value={item.status} />
        {item.held && <StatusDot tone="danger">Held by the content check</StatusDot>}
        {item.report_count > 0 && <StatusDot tone="danger">Reported by {count(item.report_count, "student", "students")}</StatusDot>}</div>
    </li>)}</ul>
    {account.has_pending_request ? <p className={surface.muted}>An administrator has been asked to suspend this account.
      {admin && <> <Link className={surface.link} href="/admin/suspensions">Open suspension requests</Link></>}</p>
      : canSuspend ? <>
        <p className={surface.muted}>Suspending signs the student out and closes the account until an administrator lifts it.</p>
        <MutationForm action="Suspend account" explain="accounts.suspend" confirm submit={(_, reason) => staffApi.suspension(account.id, true, reason)}
          onSuccess={() => onSuccess(`${account.display_name} was suspended.`)} />
      </> : !admin && canAsk ? <>
        <p className={surface.muted}>Open the uploads first. If this is deliberate misuse, ask an administrator to suspend the account. Nothing changes for the student until then.</p>
        <MutationForm action="Ask for suspension" explain="accounts.ask" submit={(_, reason) => staffApi.requestSuspension(account.id, reason)}
          onSuccess={() => onSuccess("Request sent to the administrators.")} />
      </> : null}
  </Drawer>;
}

const statuses: SupportStatus[] = ["pending", "approved", "rejected"];

export function SuspensionRequests() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<SupportStatus | "">("");
  const [selected, setSelected] = useState<SuspensionRequest>();
  const [notice, setNotice] = useState("");
  const list = useLoad(`${page}:${status}`, (signal) => staffApi.suspensionRequests({ page, status: status || undefined }, signal));
  return <StaffCard icon="lock" title="Suspension requests" explain="suspensions.list" sub="Moderators ask, an administrator decides. Waiting requests come first.">
    <div className={css.toolbar}>
      <Select label="Status" explain="suspensions.filter" value={status} options={[{ value: "", label: "All statuses" }, ...statuses.map((value) => ({ value, label: label(value) }))]}
        onChange={(event) => { setStatus(event.target.value as SupportStatus | ""); setPage(1); }} />
      <ClearFilters show={!!status} onClear={() => { setStatus(""); setPage(1); }} />
    </div>
    {notice && <p className={surface.note} role="status">{notice}</p>}
    <LoadFeedback {...list} />
    {list.data && <>
      <StaffList name="Suspension requests" items={list.data.items} rowKey={(row) => row.id} onOpen={setSelected}
        empty="No suspension requests match." columns={[
          { label: "Student", explain: "suspensions.student", cell: (row) => row.user_name },
          { label: "Asked by", explain: "suspensions.asked-by", cell: (row) => row.requester_name },
          { label: "Status", explain: "suspensions.status", cell: (row) => <Status value={row.status} />, nowrap: true },
          { label: "Sent", explain: "suspensions.sent", cell: (row) => <DateTime value={row.created_at} />, nowrap: true },
          { label: "Decided", explain: "suspensions.decided", cell: (row) => <Decided {...row} /> },
          { label: "Action", explain: "suspensions.open", cell: (row) => <button className={small} aria-label={`${row.status === "pending" ? "Review" : "View"} ${row.user_name}`}
            onClick={() => setSelected(row)}>{row.status === "pending" ? "Review" : "View"}</button>, nowrap: true },
        ]} />
      <Pagination value={list.data.pagination} onPage={setPage} />
    </>}
    {selected && <SuspensionReview row={selected} onClose={() => setSelected(undefined)} onSuccess={(text) => {
      setSelected(undefined); setNotice(text); list.reload();
    }} />}
  </StaffCard>;
}

function SuspensionReview({ row, onClose, onSuccess }: { row: SuspensionRequest; onClose: () => void; onSuccess: (notice: string) => void }) {
  const [decision, setDecision] = useState("approve");
  const own = useSession() === row.user_id;
  const canDecide = can(usePermissions(), "users", "edit") && !own;
  const approve = decision === "approve";
  return <Drawer title={`Suspend ${row.user_name}`} onClose={onClose}>
    <dl className={css.meta}>
      <div><dt>Status</dt><dd><Status value={row.status} /></dd></div>
      <div><dt>Asked by</dt><dd>{row.requester_name}</dd></div>
      <div data-explain="suspensions.reason"><dt>Reason</dt><dd>{row.reason}</dd></div>
      <div data-explain="suspensions.counts"><dt>When sent</dt><dd>{count(row.held_uploads, "held upload", "held uploads")}, reported by {count(row.report_count, "student", "students")}</dd></div>
      {row.reviewed_at && <div><dt>Decided</dt><dd><Decided {...row} /></dd></div>}
      {row.review_reason && <div><dt>Review reason</dt><dd>{row.review_reason}</dd></div>}
    </dl>
    {row.status === "pending" && <p><Link className={surface.link} href="/review/accounts">See the uploads behind this request</Link></p>}
    {row.status === "pending" && own && <p className={surface.muted}>This is about your own account, so another administrator has to decide.</p>}
    {row.status === "pending" && canDecide && <MutationForm explain="suspensions.save" action={approve ? "Suspend account" : "Reject request"} confirm
      submit={(_, reason) => staffApi.reviewSuspension(row.id, approve, reason)}
      onSuccess={() => onSuccess(approve ? `${row.user_name} was suspended.` : "Request rejected. The account stays active.")}>
      <Select label="Decision" explain="suspensions.decision" value={decision} onChange={(event) => setDecision(event.target.value)}
        options={[{ value: "approve", label: "Suspend the account" }, { value: "reject", label: "Reject, keep it active" }]} />
      <p className={surface.muted}>{approve ? "The student is signed out and cannot use NustVerse until an administrator lifts the suspension."
        : "The count of held uploads and reports starts again from zero."}</p>
    </MutationForm>}
  </Drawer>;
}
