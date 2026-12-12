"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/lib/session";
import { api, ApiError } from "@/lib/api";
import { useAllowed, useStaffSession } from "@/lib/staffSession";
import {
  allStaffPages, hasStaffAccess, staffApi, staffError, type CatalogueDecision, type CatalogueKind,
  type CatalogueRequest, type CatalogueRequestStatus, type ContentCheck, type QueueItem, type ReportedResource, type ReviewDecision,
  type ReviewDetail, type ReviewFile,
} from "@/lib/staffApi";
import type { Page } from "@/lib/api-types";
import { StatusDot, surface } from "@/components/surface/Surface";
import {
  ComboSelect, DateTime, Decided, Drawer, Empty, Input, LoadFeedback, Mark, MutationForm, Pagination, Select, StaffCard, StaffGate,
  StaffLayout, StaffList, Status, formText, label, small, useLoad, type NavItem,
} from "./StaffUi";
import { catalogueChoices } from "./catalogueChoices";
import { FlaggedAccounts } from "./Accounts";
import { ClearFilters } from "./ClearFilters";
import css from "./Staff.module.css";

const reviewNav: NavItem[] = [
  { href: "/review", label: "Resource queue", icon: "queue", explain: "review.nav.queue" },
  { href: "/review/catalogue", label: "Catalogue requests", icon: "inbox", explain: "review.nav.catalogue" },
  { href: "/review/reports", label: "Reports", icon: "report", explain: "review.nav.reports" },
  { href: "/review/accounts", label: "Flagged accounts", icon: "users", explain: "review.nav.accounts" },
];

export function ReviewHome({ section }: { section: "queue" | "catalogue" | "reports" | "accounts" }) {
  const active = reviewNav[["queue", "catalogue", "reports", "accounts"].indexOf(section)];
  return <StaffGate area="review">
    <StaffLayout area="Review" title={active.label} active={active.href} nav={reviewNav}>
      {section === "queue" ? <ResourceQueue /> : section === "catalogue" ? <CatalogueQueue /> : section === "reports" ? <ReportsQueue /> : <FlaggedAccounts />}
    </StaffLayout>
  </StaffGate>;
}

function programmeOptions(profile: ReturnType<typeof useStaffSession>["profile"]) {
  return [...new Map(profile?.moderator_scopes?.map((scope) => [
    scope.programme_id, { value: scope.programme_id, label: scope.programme_name },
  ])).values()];
}

export function ResourceQueue({ escalatedOnly = false }: { escalatedOnly?: boolean }) {
  const router = useRouter();
  const { profile } = useStaffSession();
  const admin = hasStaffAccess(profile, "admin");
  const [programme, setProgramme] = useState("");
  const [status, setStatus] = useState("pending_review");
  const [escalation, setEscalation] = useState("");
  const [page, setPage] = useState(1);
  const programmes = useLoad("programmes", async (signal) =>
    admin ? catalogueChoices("programmes", signal) : programmeOptions(profile));
  const escalated = escalatedOnly || escalation === "escalated";
  const locallyFiltered = !!programme || status === "flagged" || escalation === "regular";
  const result = useLoad(`${page}:${programme}:${status}:${escalation}`, async (signal): Promise<Page<QueueItem>> => {
    if (!locallyFiltered) return staffApi.queue({ page }, escalated, signal);
    const courses = programme ? new Set((await catalogueChoices("courses", signal, { programme_id: programme })).map((item) => item.value)) : undefined;
    const items = (await allStaffPages((index) => staffApi.queue({ page: index, per_page: 100 }, escalated, signal)))
      .filter((item) => (!courses || courses.has(item.course_id)) &&
        (status !== "flagged" || item.content_check?.flagged) &&
        (escalation !== "regular" || !item.is_escalated));
    return { items: items.slice((page - 1) * 20, page * 20), pagination: {
      page, per_page: 20, total: items.length, has_more: items.length > page * 20,
    } };
  });

  return <StaffCard icon={escalatedOnly ? "moderation" : "queue"} title={escalatedOnly ? "Escalated moderation" : "Resources waiting for review"}
    explain={escalatedOnly ? "review.queue-escalated" : "review.queue"}
    sub={result.data ? `${result.data.items.length} shown · Oldest first` : "Oldest first"}>
    <div className={css.toolbar}>
      <ComboSelect label="Programme scope" explain="review.programme-scope" listLabel="Programmes" value={programme} options={programmes.data ?? []}
        emptyLabel="All accessible programmes" onChange={(next) => { setProgramme(next); setPage(1); }} />
      <Select label="Status" explain="review.queue-status" value={status} options={[
        { value: "pending_review", label: "Pending review" }, { value: "flagged", label: "Pending review, flagged by checks" },
      ]} onChange={(event) => { setStatus(event.target.value); setPage(1); }} />
      {admin && !escalatedOnly && <Select label="Escalation" explain="review.queue-escalation" value={escalation} options={[
        { value: "", label: "All" }, { value: "regular", label: "Not escalated" }, { value: "escalated", label: "Escalated only" },
      ]} onChange={(event) => { setEscalation(event.target.value); setPage(1); }} />}
      <ClearFilters show={!!programme || status !== "pending_review" || !!escalation}
        onClear={() => { setProgramme(""); setStatus("pending_review"); setEscalation(""); setPage(1); }} />
    </div>
    {result.data?.items.some((item) => item.is_own_upload) ? (
      <p className={`${surface.muted} ${css.queueNote}`} data-explain="review.own-note">Someone else has to approve your own uploads.</p>
    ) : null}
    <LoadFeedback {...result} also={[programmes]} />
    {result.data && <>
      <StaffList name="Pending resources" items={result.data.items} rowKey={(item) => item.resource_id} empty="No resources match these filters."
        onOpen={(item) => router.push(`/review/${item.resource_id}`)}
        columns={[
          { label: "Resource", explain: "review.col-resource", cell: (item) => <Link href={`/review/${item.resource_id}`}>{item.title}</Link> },
          { label: "Course", explain: "review.col-course", cell: (item) => <><span className={surface.mono}>{item.course_code}</span> · {item.course_title}</>, width: "12rem" },
          { label: "Submitted by", explain: "review.col-uploader", cell: (item) => item.uploader_name },
          { label: "Status", explain: "review.col-status", cell: (item) => <div className={css.dots}><Status value={item.status} explain="review.status-pending" />
            {item.is_own_upload && <Mark explain="review.own-upload"><StatusDot tone="blue">Your upload</StatusDot></Mark>}
            {item.is_escalated && <Status value="escalated" explain="review.escalated-dot" />}
            {item.content_check?.flagged && <Mark explain="review.flagged"><StatusDot tone="danger">Flagged: {reasons(item.content_check)}</StatusDot></Mark>}</div> },
          { label: "Waiting since", explain: "review.col-waiting", cell: (item) => <DateTime value={item.pending_since} />, nowrap: true },
        ]} />
      <Pagination value={result.data.pagination} onPage={setPage} />
    </>}
  </StaffCard>;
}

const kindOptions = ["course", "instructor", "term", "resource_type"].map((kind) => ({ value: kind, label: label(kind) }));

function CatalogueQueue() {
  const user = useSession();
  const { profile } = useStaffSession();
  const admin = hasStaffAccess(profile, "admin");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<CatalogueRequestStatus | "">("");
  const [kind, setKind] = useState<CatalogueKind | "">("");
  const [programme, setProgramme] = useState("");
  const [selected, setSelected] = useState<CatalogueRequest>();
  const [notice, setNotice] = useState("");
  const programmes = useLoad("programmes", (signal) =>
    admin ? catalogueChoices("programmes", signal) : Promise.resolve(programmeOptions(profile)));
  const queue = useLoad(`${page}:${programme}:${status}:${kind}`, (signal) => staffApi.catalogueRequests({
    page, status: status || undefined, kind: kind || undefined, programme_id: programme,
  }, signal));
  const stages = ["pending_moderator", "pending_admin", "approved", "rejected"];
  const own = (row: CatalogueRequest) => !admin && row.requester_id === user;
  const open = (row: CatalogueRequest) => admin ? row.status.startsWith("pending_") : row.status === "pending_moderator" && !own(row);
  return <StaffCard icon="inbox" title="Catalogue requests" explain="review.catalogue" sub="Missing courses, instructors, terms and types. Waiting requests first, then decided ones">
    <div className={css.toolbar}>
      <ComboSelect label="Programme scope" explain="review.programme-scope" listLabel="Programmes" value={programme} options={programmes.data ?? []}
        emptyLabel="All accessible programmes" onChange={(next) => { setProgramme(next); setPage(1); }} />
      <Select label="Request type" explain="review.cat-type" value={kind} options={[{ value: "", label: "All types" }, ...kindOptions]}
        onChange={(event) => { setKind(event.target.value as CatalogueKind | ""); setPage(1); }} />
      <Select label="Stage" explain="review.cat-stage" value={status} options={[{ value: "", label: "All stages" }, ...stages.map((stage) => ({ value: stage, label: label(stage) }))]}
        onChange={(event) => { setStatus(event.target.value as CatalogueRequestStatus | ""); setPage(1); }} />
      <ClearFilters show={!!programme || !!kind || !!status}
        onClear={() => { setProgramme(""); setKind(""); setStatus(""); setPage(1); }} />
    </div>
    {notice && <p role="status">{notice}</p>}
    <LoadFeedback {...queue} also={[programmes]} />
    {queue.data && <>
      <StaffList name="Catalogue requests" rowKey={(row) => row.id} items={queue.data.items} empty="No catalogue requests yet." onOpen={setSelected}
        columns={[
          { label: "Request", explain: "review.cat-col-request", cell: (row) => [row.proposed_code, row.proposed_name].filter(Boolean).join(" · ") },
          { label: "Type", explain: "review.cat-col-type", cell: (row) => label(row.kind) },
          { label: "Programme", explain: "review.cat-col-programme", cell: (row) => row.programme_name ?? "Unspecified" },
          { label: "Stage", explain: "review.cat-col-stage", cell: (row) => <Status value={row.status} />, nowrap: true },
          { label: "Decided", explain: "review.cat-col-decided", cell: (row) => row.status === "pending_admin" ? <Decided /> : <Decided {...row} /> },
          { label: "Action", explain: "review.cat-col-action", cell: (row) => <button className={small} aria-label={`${open(row) ? "Review" : "View"} ${row.proposed_name}`} onClick={() => setSelected(row)}>{open(row) ? "Review" : "View"}</button>, nowrap: true },
        ]} />
      <Pagination value={queue.data.pagination} onPage={setPage} />
    </>}
    {selected && <CatalogueReview request={selected} admin={admin} own={own(selected)} open={open(selected)} onClose={() => setSelected(undefined)} onSuccess={() => {
      setSelected(undefined); setNotice(admin ? "Catalogue decision saved." : "Sent to an administrator for the final decision."); queue.reload();
    }} />}
  </StaffCard>;
}

const resolutionSections = { course: "courses", instructor: "instructors", term: "terms", resource_type: "resource-types" } as const;
const ADD_NEW = "new";
const seasons = ["Spring", "Summer", "Fall", "Winter"].map((value) => ({ value, label: value }));
function CatalogueReview({ request, admin, own, open, onClose, onSuccess }: { request: CatalogueRequest; admin: boolean; own: boolean; open: boolean; onClose: () => void; onSuccess: () => void }) {
  // Administrators decide at either stage; a moderator only checks a request and sends it on.
  const [decision, setDecision] = useState<CatalogueDecision>(admin ? "approved" : "pending_admin");
  const [choice, setChoice] = useState<string>();
  const approving = open && decision === "approved";
  const kind = label(request.kind).toLowerCase();
  const options = useLoad(String(approving), (signal) => approving
    ? catalogueChoices(resolutionSections[request.kind], signal, request.kind === "course" ? { programme_id: request.programme_id } : {})
    : Promise.resolve([]));
  // Adding is the normal answer to "this is missing". An entry with the same name is offered first.
  const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const same = options.data?.find((item) => plain(item.label) === plain(request.proposed_name) ||
    (request.kind === "course" && !!request.proposed_code && plain(item.label.split(" · ")[0]) === plain(request.proposed_code)));
  const entry = choice ?? same?.value ?? ADD_NEW;
  const adding = approving && entry === ADD_NEW;
  const term = /(spring|summer|fall|winter)\D*(\d{4})/i.exec(request.proposed_name);

  return <Drawer title={request.proposed_name} onClose={onClose}>
    <dl className={css.meta} data-explain="review.cat-details">
      <div><dt>Stage</dt><dd><Status value={request.status} /></dd></div>
      <div><dt>Request</dt><dd>{label(request.kind)}{request.proposed_code ? ` · ${request.proposed_code}` : ""}</dd></div>
      <div><dt>From</dt><dd>{request.requester_name ?? "Requester"} · {request.programme_name ?? "Programme"}</dd></div>
      <div><dt>Sent</dt><dd><DateTime value={request.created_at} /></dd></div>
      {request.details && <div><dt>Details</dt><dd>{request.details}</dd></div>}
      {request.reviewed_at && <div><dt>{request.status === "pending_admin" ? "Sent on by" : "Decided"}</dt><dd><Decided {...request} /></dd></div>}
      {request.review_reason && <div><dt>Review reason</dt><dd>{request.review_reason}</dd></div>}
    </dl>
    {!open && !admin && request.status.startsWith("pending_") && <p>{own && request.status === "pending_moderator"
      ? "This is your own request, so another moderator or an administrator has to check it."
      : "Waiting for an administrator to approve or reject it."}</p>}
    {open && !admin && <p>Check that this is real and not already listed, then send it on. An administrator approves or rejects it.</p>}
    {open && <MutationForm explain={!admin ? "review.cat-send" : decision === "rejected" ? "review.cat-reject" : "review.cat-approve"} action={!admin ? "Send to administrator" : adding ? `Approve and add ${kind}` : approving ? "Approve" : "Save decision"}
      reason={decision === "rejected" ? "required" : "optional"} confirm={decision === "rejected"} onSuccess={onSuccess}
      onError={(error) => adding && error instanceof ApiError && error.code === "conflict"
        ? `This ${kind} is already in the catalogue. Choose it from the list.` : staffError(error)}
      submit={(data, reason) => staffApi.reviewCatalogue(request.id, {
        decision, reason: reason || undefined,
        ...(adding ? { new_entry: request.kind === "term"
          ? { season: formText(data, "season"), year: Number(formText(data, "year")) }
          : { name: formText(data, "entry-name"), code: request.kind === "course" ? formText(data, "entry-code") : undefined } }
          : approving ? { resolved_id: entry } : {}),
      })}>
      {admin && <Select label="Decision" explain="review.cat-decision" value={decision} onChange={(event) => setDecision(event.target.value as CatalogueDecision)}
        options={[{ value: "approved", label: "Approve" }, { value: "rejected", label: "Reject" }]} />}
      {approving && <>
        <LoadFeedback {...options} />
        <Select label="Catalogue" explain="review.cat-entry" value={entry} onChange={(event) => setChoice(event.target.value)}
          options={[{ value: ADD_NEW, label: `Add as a new ${kind}` },
            ...(options.data ?? []).map((item) => ({ ...item, label: `Already listed: ${item.label}` }))]} />
        {adding && request.kind !== "term" && <Input label={request.kind === "course" ? "Course title" : "Name"} explain="review.cat-new-name"
          name="entry-name" required maxLength={200} defaultValue={request.proposed_name} />}
        {adding && request.kind === "course" && <Input label="Course code" explain="review.cat-new-code" name="entry-code" required maxLength={80}
          pattern="[A-Za-z0-9][A-Za-z0-9\s\-]*" defaultValue={request.proposed_code ?? ""} />}
        {adding && request.kind === "term" && <>
          <Select label="Season" explain="review.cat-season" name="season" defaultValue={seasons.find(({ value }) => value.toLowerCase() === term?.[1].toLowerCase())?.value ?? "Fall"} options={seasons} />
          <Input label="Year" explain="review.cat-year" name="year" type="number" required min={2000} max={2100} defaultValue={term?.[2] ?? ""} />
        </>}
      </>}
    </MutationForm>}
  </Drawer>;
}

function ReportsQueue() {
  const router = useRouter();
  const { profile } = useStaffSession();
  const admin = hasStaffAccess(profile, "admin");
  const [programme, setProgramme] = useState("");
  const [page, setPage] = useState(1);
  const [dismissing, setDismissing] = useState<ReportedResource>();
  const [notice, setNotice] = useState("");
  const canDismiss = useAllowed("review", "edit");
  const programmes = useLoad("programmes", async (signal) =>
    admin ? catalogueChoices("programmes", signal) : programmeOptions(profile));
  const reports = useLoad(`${page}:${programme}`, (signal) =>
    staffApi.reports({ page, programme_id: programme || undefined }, signal));
  return <StaffCard icon="report" title="Reported resources" explain="review.reports"
    sub="Resources students reported, most reports first. Access follows your programme scope.">
    <div className={css.toolbar}>
      <ComboSelect label="Programme scope" explain="review.programme-scope" listLabel="Programmes" value={programme} options={programmes.data ?? []}
        emptyLabel="All accessible programmes" onChange={(next) => { setProgramme(next); setPage(1); }} />
      <ClearFilters show={!!programme} onClear={() => { setProgramme(""); setPage(1); }} />
    </div>
    {notice && <p role="status">{notice}</p>}
    <LoadFeedback {...reports} also={[programmes]} />
    {reports.data && <>
      <StaffList name="Reported resources" items={reports.data.items} rowKey={(item) => item.resource_id}
        onOpen={(item) => router.push(`/review/${item.resource_id}`)} empty="No reported resources need review." columns={[
          { label: "Resource", explain: "review.rep-col-resource", cell: (item) => <><Link href={`/review/${item.resource_id}`}>{item.title}</Link>
            <br /><span className={surface.muted}><span className={surface.mono}>{item.course_code}</span> · {item.course_title}</span></> },
          { label: "Programme", explain: "review.rep-col-programme", cell: (item) => <span title={item.programme_names.join(", ")}>
            {item.programme_names[0] ?? "Unlinked"}{item.programme_names.length > 1 ? ` +${item.programme_names.length - 1} more` : ""}</span> },
          { label: "Reports", explain: "review.rep-col-reports", cell: (item) => item.report_count, nowrap: true },
          { label: "Latest reason", explain: "review.rep-col-reason", cell: (item) => <LatestReason reason={item.latest_reasons[0]} /> },
          { label: "Status", explain: "review.rep-col-status", cell: (item) => <Status value={item.status} />, nowrap: true },
          { label: "Action", explain: "review.rep-col-action", cell: (item) => <div className={css.actions}>
            <Link className={small} data-explain="review.rep-review" href={`/review/${item.resource_id}`} aria-label={`Review ${item.title}`}>Review</Link>
            {canDismiss && <button className={small} data-explain="review.rep-dismiss" aria-label={`Dismiss reports on ${item.title}`}
              onClick={() => { setNotice(""); setDismissing(item); }}>Dismiss</button>}
          </div>, nowrap: true },
        ]} />
      <Pagination value={reports.data.pagination} onPage={setPage} />
    </>}
    {admin && <Link className={surface.link} data-explain="review.hidden-link" href="/admin/hidden">View hidden and archived</Link>}
    {dismissing && <Drawer title={`Dismiss reports: ${dismissing.title}`} onClose={() => setDismissing(undefined)}>
      <p className={surface.muted} data-explain="review.rep-dismiss-note">The resource stays {dismissing.status}. {dismissing.report_count === 1
        ? "Its open report is" : `Its ${dismissing.report_count} open reports are`} marked resolved with your reason.</p>
      <MutationForm explain="review.rep-dismiss-save" action="Dismiss reports" confirm reasonLength={[3, 500]}
        submit={(_, reason) => staffApi.dismissReports(dismissing.resource_id, reason)}
        onSuccess={() => { setNotice(`Reports dismissed for ${dismissing.title}.`); setDismissing(undefined); reports.reload(); }} />
    </Drawer>}
  </StaffCard>;
}

function LatestReason({ reason }: { reason?: ReportedResource["latest_reasons"][number] }) {
  if (!reason) return null;
  return <>
    {reason.category && <strong>{label(reason.category)}</strong>}
    {reason.category && reason.details && " · "}
    {reason.details && <span className={surface.muted}>{reason.details.length > 90 ? `${reason.details.slice(0, 89)}…` : reason.details}</span>}
    <br /><span className={surface.muted}><DateTime value={reason.created_at} /></span>
  </>;
}

export function ReviewResource({ id }: { id: string }) {
  return <StaffGate area="review"><ResourceScreen key={id} id={id} /></StaffGate>;
}

function ResourceScreen({ id }: { id: string }) {
  const { profile } = useStaffSession();
  const admin = hasStaffAccess(profile, "admin");
  const [notice, setNotice] = useState("");
  const [removed, setRemoved] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const resource = useLoad(id, (signal) => staffApi.resource(id, signal));
  const history = useLoad(historyPage, (signal) => staffApi.history(id, historyPage, signal));
  const item = resource.data;
  return <StaffLayout area="Review" title={item?.title ?? "Resource review"} nav={reviewNav} active="/review">
    <div className={css.buttons}><Link className={small} data-explain="review.back" href="/review">Back to queue</Link>
      {admin && <Link className={small} data-explain="review.hidden-link" href="/admin/hidden">Hidden and archived</Link>}</div>
    {notice && <p className={surface.note} role="status">{notice}</p>}
    {removed ? <Link className={surface.link} href="/admin/hidden">Return to hidden and archived</Link> : <>
      <LoadFeedback {...resource} />
      {item && <div className={css.reviewColumns}>
        <div className={css.stack}>
        <StaffCard icon="file" title={item.title} explain="review.res-card" sub={<span className={css.dots}><Status value={item.status} explain="review.res-status" />
            {item.is_escalated && <Status value="escalated" explain="review.escalated-dot" />}
            {item.is_own_upload && <Mark explain="review.own-upload"><StatusDot tone="blue">Your upload</StatusDot></Mark>}
          </span>}>
          <dl className={css.meta}>
            <div data-explain="review.res-course"><dt>Course</dt><dd>{item.course_code} · {item.course_title} · {item.school_abbreviation}</dd></div>
            <div data-explain="review.res-uploader"><dt>Submitted by</dt><dd>{item.uploader_name}{item.uploader_year_tag ? ` · ${item.uploader_year_tag}` : ""}</dd></div>
            <div data-explain="review.res-type"><dt>Type</dt><dd>{item.resource_type_name}</dd></div>
            <div data-explain="review.res-term"><dt>Term and instructor</dt><dd>{item.term_season ? `${item.term_season} ${item.term_year}` : "Unknown term"} · {item.instructor_name ?? "Unknown instructor"}</dd></div>
            <div data-explain="review.res-revision"><dt>Revision</dt><dd>{item.revision_number} · Updated <DateTime value={item.updated_at} /></dd></div>
            {item.pending_since && <div data-explain="review.res-waiting"><dt>Waiting since</dt><dd><DateTime value={item.pending_since} /></dd></div>}
            {item.description && <div data-explain="review.res-description"><dt>Description</dt><dd>{item.description}</dd></div>}
            {item.tags.length > 0 && <div data-explain="review.res-tags"><dt>Tags</dt><dd>{item.tags.join(", ")}</dd></div>}
          </dl>
          {item.link_url && /^https?:\/\//i.test(item.link_url) && <a className={surface.link} data-explain="review.res-link" href={item.link_url} target="_blank" rel="noreferrer">Open submitted link (new tab)</a>}
        </StaffCard>
        <StaffCard icon="check" title="Files and automated checks" explain="review.checks" sub="Scans, duplicates and previews">
        <div className={css.stack}>
          {item.content_check ? <div className={css.checks}>
            <p data-explain="review.check-result">{item.content_check.flagged ? <StatusDot tone="danger">Flagged: {reasons(item.content_check)}</StatusDot> : <Status value="passed" />}</p>
            <p data-explain="review.check-meta">Checked <DateTime value={item.content_check.checked_at} /> · {label(item.content_check.provider)}</p>
            {item.content_check.text_score !== undefined && <p data-explain="review.check-text">Abusive language: {finding(item.content_check.text_score, item.content_check.text_threshold)}</p>}
            {item.content_check.image_score !== undefined && <p data-explain="review.check-image">Nudity in images: {finding(item.content_check.image_score, item.content_check.image_threshold)}</p>}
            {item.content_check.action === "hold" && <p data-explain="review.check-hold">The check held this upload, so nobody else can see it. Open the files and decide: approve it if the check is wrong, or reject it with a reason.</p>}
          </div> : <p className={surface.muted} data-explain="review.check-none">No content check result recorded.</p>}
          {item.duplicate_flags.length > 0 && <><h3 className={css.subhead} data-explain="review.duplicates">Possible duplicates</h3><ul className={css.reports}>
            {item.duplicate_flags.map((flag) => <li key={flag.candidate_resource_id} data-explain="review.duplicate-row">
              <Link href={`/review/${flag.candidate_resource_id}`}>{flag.candidate_title}</Link> · {Math.round(flag.similarity * 100)}% similar
            </li>)}
          </ul></>}
          {item.files.map((file) => <ResourceFile key={file.id} item={item} file={file} onPreview={history.reload} />)}
          {!item.files.length && <p className={surface.muted}>No attached files.</p>}
        </div>
        </StaffCard>
        <StaffCard icon="audit" title="Moderation history" explain="review.history" sub="Every decision on this resource">
          <LoadFeedback {...history} />
          {history.data && <>
            <StaffList name="Moderation history" rowKey={(row) => row.id} items={history.data.items} empty="No moderation events recorded."
              columns={[
                { label: "Action", explain: "review.hist-action", cell: (row) => label(row.action) },
                { label: "Reviewer", explain: "review.hist-reviewer", cell: (row) => row.actor_name || "System" },
                { label: "Reason", explain: "review.hist-reason", cell: (row) => row.reason ?? "None recorded" },
                { label: "When", explain: "review.hist-when", cell: (row) => <DateTime value={row.created_at} /> },
              ]} />
            <Pagination value={history.data.pagination} onPage={setHistoryPage} />
          </>}
        </StaffCard>
        </div>
        <div className={css.stack}>
        <DecisionForm key={item.status} item={item} admin={admin} onSuccess={() => {
          setNotice("Resource decision saved."); resource.reload(); history.reload();
        }} onRemoved={() => { setNotice("Resource permanently removed."); setRemoved(true); }} />
        <StaffCard icon="report" title="Reports" explain="review.res-reports" sub={`${item.reports.length} from students`}>
          {!item.reports.length ? <p className={surface.muted}>No reports for this resource.</p> : <ul className={css.reports}>
            {item.reports.map((report) => <li key={report.reporter_id} data-explain="review.res-report-row">
              <strong>{report.reporter_name}</strong> · <DateTime value={report.created_at} />
              <ReportReason reason={report.reason} />
            </li>)}
          </ul>}
        </StaffCard>
        </div>
      </div>}
    </>}
  </StaffLayout>;
}

/** Scores are long floats; three decimals are enough to compare with the threshold. */
function reasons(check: ContentCheck) {
  return [
    (check.text_score ?? 0) >= check.text_threshold && "abusive language",
    (check.image_score ?? 0) >= check.image_threshold && "nudity",
  ].filter(Boolean).join(" and ");
}

function finding(score: number, threshold: number) {
  const percent = (value: number) => `${Math.round(value * 1000) / 10}%`;
  return `${score >= threshold ? "found" : "not found"} (score ${percent(score)}, held from ${percent(threshold)})`;
}

function ReportReason({ reason }: { reason: string }) {
  try {
    const report: { category?: unknown; details?: unknown } | null = JSON.parse(reason);
    if (typeof report?.category === "string") return <>
      <p><Status value={report.category} explain="review.report-category" /></p>
      {typeof report.details === "string" && <p>{report.details}</p>}
    </>;
  } catch {
    // Older reports store a plain-text reason.
  }
  return <p>{reason}</p>;
}

function ResourceFile({ item, file, onPreview }: { item: ReviewDetail; file: ReviewFile; onPreview: () => void }) {
  const [target, setTarget] = useState<{ url: string }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const image = file.detected_format === "jpg" || file.detected_format === "png";
  const inline = image || file.detected_format === "pdf";
  const reviewPreview = inline && item.status === "pending_review" && !item.is_own_upload;
  const publishedDownload = item.status === "published";
  const allowed = file.storage_state === "clean" && (reviewPreview || publishedDownload);
  return <div className={css.panel} data-explain="review.file">
    <h3>{file.original_name}</h3>
    <p>{new Intl.NumberFormat("en-PK").format(file.byte_size)} bytes · {file.extracted_pages} extracted pages</p>
    <p className={css.dots}><span>File check <Status value={file.check_status} explain="review.file-check" /></span><span>Antivirus <Status value={file.antivirus_result} explain="review.antivirus" /></span></p>
    {file.duplicate_of_file_id && <p data-explain="review.file-dup">Matched an existing file.</p>}
    {file.extracted_preview && <details data-explain="review.extracted"><summary>Extracted text</summary><p>{file.extracted_preview}</p></details>}
    {allowed ? <div><button className={small} data-explain="review.file-preview" disabled={busy} onClick={async () => {
      setBusy(true); setError("");
      try {
        setTarget(reviewPreview ? await staffApi.preview(item.resource_id, file.id) : await api.download(item.resource_id, file.id));
        if (reviewPreview) onPreview();
      } catch (error) { setError(staffError(error)); }
      finally { setBusy(false); }
    }}>{busy ? "Preparing…" : reviewPreview ? (target ? "Refresh preview" : "Load preview") : "Get download link"}</button></div>
      : <p className={surface.muted} data-explain="review.file-locked">Signed file access is unavailable for this format or review state.</p>}
    {error && <p className={surface.error} role="alert">{error}</p>}
    {allowed && target && (reviewPreview && file.detected_format === "pdf"
      ? <iframe className={css.preview} src={target.url} title={`PDF preview of ${file.original_name}`} referrerPolicy="no-referrer" />
      : reviewPreview && image
        // eslint-disable-next-line @next/next/no-img-element
        ? <img className={css.previewImage} src={target.url} alt={`Preview of ${file.original_name}`} referrerPolicy="no-referrer" />
        : <a className={surface.link} href={target.url} rel="noreferrer" download>Download {file.original_name}</a>)}
  </div>;
}

const decisionLabels: Record<ReviewDecision, string> = {
  published: "Approve", changes_requested: "Request changes", rejected: "Reject", hidden: "Hide", archived: "Archive",
};
function DecisionForm({ item, admin, onSuccess, onRemoved }: {
  item: ReviewDetail; admin: boolean; onSuccess: () => void; onRemoved: () => void;
}) {
  const options: ReviewDecision[] = item.status === "pending_review"
    ? ["published", ...(item.content_check?.action === "hold" ? [] : ["changes_requested" as const]), "rejected"]
    : item.status === "published" ? ["hidden", "archived"]
    : item.status === "hidden" ? (admin ? ["published", "archived"] : ["archived"])
    : item.status === "archived" && admin ? ["published"] : [];
  const restorable = item.status === "hidden" || item.status === "archived";
  const [decision, setDecision] = useState<ReviewDecision>(options[0]);
  const [remove, setRemove] = useState(false);
  if (item.is_own_upload && item.status === "pending_review") {
    return <Empty><p>This is your upload. Another moderator or administrator has to review it.</p></Empty>;
  }
  if (!options.length) return <Empty><p>No review actions are available in this state.</p></Empty>;
  const required = decision === "changes_requested" || decision === "rejected";
  return <StaffCard icon="moderation" title="Review decision" explain="review.decision"
    sub={restorable ? "Restore puts it back in the archive for students" : "Approve, request changes or reject"}>
    <MutationForm explain="review.decision-save" action="Save decision" reason={required ? "required" : "optional"}
      confirm={["rejected", "hidden", "archived"].includes(decision)}
      onError={(error) => restorable && error instanceof ApiError && error.code === "conflict"
        ? "The same file was uploaded again since. Archive or remove the newer copy first."
        : staffError(error, decision === "published" && item.is_own_upload)}
      submit={(_, reason) => staffApi.review(item.resource_id, { decision, reason: reason || undefined })} onSuccess={onSuccess}>
      <Select label="Decision" explain="review.decision-select" value={decision} onChange={(event) => setDecision(event.target.value as ReviewDecision)}
        options={options.map((value) => ({ value, label: restorable && value === "published" ? "Restore" : decisionLabels[value] }))} />
    </MutationForm>
    {admin && restorable && (remove
      ? <MutationForm explain="review.remove-save" action="Permanently remove" confirm onSuccess={onRemoved} submit={(_, reason) => staffApi.removeResource(item.resource_id, reason)} />
      : <div><button type="button" className={small} data-explain="review.remove" onClick={() => setRemove(true)}>Remove permanently</button></div>)}
  </StaffCard>;
}
