"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { useStaffSession } from "@/lib/staffSession";
import {
  allStaffPages, hasStaffAccess, staffApi, staffError, type CatalogueDecision, type CatalogueKind,
  type CatalogueRequest, type CatalogueRequestStatus, type QueueItem, type ReviewDecision,
  type ReviewDetail, type ReviewFile,
} from "@/lib/staffApi";
import type { Page } from "@/lib/api-types";
import { Badge } from "@/components/ui/Badge";
import form from "@/components/ui/form.module.css";
import {
  DateTime, Drawer, Empty, Input, LoadFeedback, MutationForm, Pagination, Select, StaffGate,
  StaffLayout, StaffList, Status, formText, label, primary, secondary, useLoad,
} from "./StaffUi";
import { catalogueChoices, uuidPattern } from "./catalogueChoices";
import css from "./Staff.module.css";

const reviewNav = [
  { href: "/review", label: "Resource queue" },
  { href: "/review/catalogue", label: "Catalogue requests" },
  { href: "/review/reports", label: "Reports" },
];

export function ReviewHome({ section }: { section: "queue" | "catalogue" | "reports" }) {
  const active = reviewNav[section === "queue" ? 0 : section === "catalogue" ? 1 : 2];
  return <StaffGate area="review">
    <StaffLayout area="Review" title={active.label} active={active.href} nav={reviewNav}>
      {section === "queue" ? <ResourceQueue /> : section === "catalogue" ? <CatalogueQueue /> : <ReportLookup />}
    </StaffLayout>
  </StaffGate>;
}

function programmeOptions(profile: ReturnType<typeof useStaffSession>["profile"]) {
  return [...new Map(profile?.moderator_scopes?.map((scope) => [
    scope.programme_id, { value: scope.programme_id, label: scope.programme_name },
  ])).values()];
}

export function ResourceQueue({ escalatedOnly = false }: { escalatedOnly?: boolean }) {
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

  return <>
    <div className={css.toolbar}>
      <Select label="Programme scope" value={programme} options={[{ value: "", label: "All accessible programmes" }, ...programmes.data ?? []]}
        onChange={(event) => { setProgramme(event.target.value); setPage(1); }} />
      <Select label="Status" value={status} options={[
        { value: "pending_review", label: "Pending review" }, { value: "flagged", label: "Pending review, flagged by checks" },
      ]} onChange={(event) => { setStatus(event.target.value); setPage(1); }} />
      {admin && !escalatedOnly && <Select label="Escalation" value={escalation} options={[
        { value: "", label: "All" }, { value: "regular", label: "Not escalated" }, { value: "escalated", label: "Escalated only" },
      ]} onChange={(event) => { setEscalation(event.target.value); setPage(1); }} />}
    </div>
    {programmes.error && <LoadFeedback {...programmes} />}
    <LoadFeedback {...result} />
    {result.data && <>
      <p role="status">{result.data.items.length} shown · Oldest first</p>
      <StaffList name="Pending resources" items={result.data.items} rowKey={(item) => item.resource_id} empty="No resources match these filters."
        columns={[
          { label: "Resource", cell: (item) => <Link href={`/review/${item.resource_id}`}>{item.title}</Link> },
          { label: "Course", cell: (item) => `${item.course_code} · ${item.course_title}` },
          { label: "Submitted by", cell: (item) => item.uploader_name },
          { label: "Status", cell: (item) => <div className={form.actions}><Status value={item.status} />
            {item.is_escalated && <Status value="escalated" />}
            {item.content_check?.flagged && <Status value="flagged" />}</div> },
          { label: "Waiting since", cell: (item) => <DateTime value={item.pending_since} /> },
        ]} />
      <Pagination value={result.data.pagination} onPage={setPage} />
    </>}
  </>;
}

const kindOptions = ["course", "instructor", "term", "resource_type"].map((kind) => ({ value: kind, label: label(kind) }));

function CatalogueQueue() {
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
  const stages = [
    ...(profile?.roles.includes("moderator") ? ["pending_moderator"] : []),
    ...(admin ? ["pending_admin"] : []),
  ];
  return <>
    <div className={css.toolbar}>
      <Select label="Programme scope" value={programme} options={[{ value: "", label: "All accessible programmes" }, ...programmes.data ?? []]}
        onChange={(event) => { setProgramme(event.target.value); setPage(1); }} />
      <Select label="Request type" value={kind} options={[{ value: "", label: "All types" }, ...kindOptions]}
        onChange={(event) => { setKind(event.target.value as CatalogueKind | ""); setPage(1); }} />
      <Select label="Stage" value={status} options={[{ value: "", label: "All accessible stages" }, ...stages.map((stage) => ({ value: stage, label: label(stage) }))]}
        onChange={(event) => { setStatus(event.target.value as CatalogueRequestStatus | ""); setPage(1); }} />
    </div>
    {programmes.error && <LoadFeedback {...programmes} />}
    {notice && <p role="status">{notice}</p>}
    <LoadFeedback {...queue} />
    {queue.data && <>
      <StaffList name="Catalogue requests" rowKey={(row) => row.id} items={queue.data.items} empty="No catalogue requests need your review."
        columns={[
          { label: "Request", cell: (row) => [row.proposed_code, row.proposed_name].filter(Boolean).join(" · ") },
          { label: "Type", cell: (row) => label(row.kind) },
          { label: "Programme", cell: (row) => row.programme_name ?? "Unspecified" },
          { label: "Stage", cell: (row) => <Status value={row.status} /> },
          { label: "Action", cell: (row) => <button className={secondary} aria-label={`Review ${row.proposed_name}`} onClick={() => setSelected(row)}>Review</button> },
        ]} />
      <Pagination value={queue.data.pagination} onPage={setPage} />
    </>}
    {selected && <CatalogueReview request={selected} onClose={() => setSelected(undefined)} onSuccess={() => {
      setSelected(undefined); setNotice("Catalogue decision saved."); queue.reload();
    }} />}
  </>;
}

const resolutionSections = { course: "courses", instructor: "instructors", term: "terms", resource_type: "resource-types" } as const;
function CatalogueReview({ request, onClose, onSuccess }: { request: CatalogueRequest; onClose: () => void; onSuccess: () => void }) {
  const moderator = request.status === "pending_moderator";
  const [decision, setDecision] = useState<CatalogueDecision>(moderator ? "pending_admin" : "approved");
  const approving = decision === "approved";
  const options = useLoad(String(approving), (signal) => approving
    ? catalogueChoices(resolutionSections[request.kind], signal, request.kind === "course" ? { programme_id: request.programme_id } : {})
    : Promise.resolve([]));

  return <Drawer title={request.proposed_name} onClose={onClose}>
    <div className={css.panel}>
      <Status value={request.status} />
      <p>{label(request.kind)}{request.proposed_code ? ` · ${request.proposed_code}` : ""}</p>
      <p>{request.requester_name ?? "Requester"} · {request.programme_name ?? "Programme"} · <DateTime value={request.created_at} /></p>
      {request.details && <p>{request.details}</p>}
    </div>
    <MutationForm action="Save catalogue decision" confirm={decision === "rejected"} onSuccess={onSuccess}
      submit={(data, reason) => staffApi.reviewCatalogue(request.id, {
        decision, reason, resolved_id: approving ? formText(data, "resolution") : undefined,
      })}>
      <Select label="Decision" value={decision} onChange={(event) => setDecision(event.target.value as CatalogueDecision)}
        options={[moderator ? { value: "pending_admin", label: "Send to administrator" } : { value: "approved", label: "Approve" },
          { value: "rejected", label: "Reject" }]} />
      {approving && <>
        <LoadFeedback {...options} />
        <Select label="Approved catalogue entry" name="resolution" required defaultValue=""
          options={[{ value: "", label: "Select an existing entry" }, ...options.data ?? []]} />
        {!options.busy && options.data?.length === 0 && <p>Create or link an eligible catalogue entry in Admin first.</p>}
      </>}
    </MutationForm>
  </Drawer>;
}

function ReportLookup() {
  const { profile } = useStaffSession();
  const router = useRouter();
  return <div className={css.panel}>
    <p>Open a resource by ID to see its reports and moderation history. Access follows your programme scope.</p>
    <form className={css.toolbar} onSubmit={(event) => {
      event.preventDefault();
      router.push(`/review/${encodeURIComponent(formText(new FormData(event.currentTarget), "resource"))}`);
    }}>
      <Input label="Resource ID" name="resource" required pattern={uuidPattern} />
      <button className={primary}>Open resource</button>
    </form>
    {hasStaffAccess(profile, "admin") && <Link href="/admin/hidden">View hidden resources</Link>}
  </div>;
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
    <div className={form.actions}><Link href="/review">Back to queue</Link>
      {admin && <Link href="/admin/hidden">Hidden resources</Link>}</div>
    {notice && <p role="status">{notice}</p>}
    {removed ? <Link href="/admin/hidden">Return to hidden resources</Link> : <>
      <LoadFeedback {...resource} />
      {item && <>
        <section className={css.panel} aria-label="Resource metadata">
          <div className={form.actions}><Status value={item.status} />
            {item.is_escalated && <Status value="escalated" />}
            {item.is_own_upload && <Badge tone="blue">Your upload</Badge>}
          </div>
          <dl className={css.meta}>
            <div><dt>Course</dt><dd>{item.course_code} · {item.course_title} · {item.school_abbreviation}</dd></div>
            <div><dt>Submitted by</dt><dd>{item.uploader_name}{item.uploader_year_tag ? ` · ${item.uploader_year_tag}` : ""}</dd></div>
            <div><dt>Type</dt><dd>{item.resource_type_name}</dd></div>
            <div><dt>Term and instructor</dt><dd>{item.term_season ? `${item.term_season} ${item.term_year}` : "Unknown term"} · {item.instructor_name ?? "Unknown instructor"}</dd></div>
            <div><dt>Revision</dt><dd>{item.revision_number} · Updated <DateTime value={item.updated_at} /></dd></div>
            {item.pending_since && <div><dt>Waiting since</dt><dd><DateTime value={item.pending_since} /></dd></div>}
            {item.description && <div><dt>Description</dt><dd>{item.description}</dd></div>}
            {item.tags.length > 0 && <div><dt>Tags</dt><dd>{item.tags.join(", ")}</dd></div>}
          </dl>
          {item.link_url && /^https?:\/\//i.test(item.link_url) && <a href={item.link_url} target="_blank" rel="noreferrer">Open submitted link (new tab)</a>}
        </section>
        <section className={css.panel}><h2>Files and automated checks</h2>
          {item.content_check ? <div className={css.stack}>
            <Status value={item.content_check.flagged ? "flagged" : "passed"} />
            <p>Checked <DateTime value={item.content_check.checked_at} /> · {label(item.content_check.provider)}</p>
            {item.content_check.text_score !== undefined && <p>Text score {item.content_check.text_score} · Threshold {item.content_check.text_threshold}</p>}
            {item.content_check.image_score !== undefined && <p>Image score {item.content_check.image_score} · Threshold {item.content_check.image_threshold}</p>}
            {item.content_check.action === "hold" && <p>This item is on hold. Approve or reject it to finish review.</p>}
          </div> : <p>No content check result recorded.</p>}
          {item.duplicate_flags.length > 0 && <><h3>Possible duplicates</h3><ul>
            {item.duplicate_flags.map((flag) => <li key={flag.candidate_resource_id}>
              <Link href={`/review/${flag.candidate_resource_id}`}>{flag.candidate_title}</Link> · {Math.round(flag.similarity * 100)}% similar
            </li>)}
          </ul></>}
          {item.files.map((file) => <ResourceFile key={file.id} item={item} file={file} onPreview={history.reload} />)}
          {!item.files.length && <p>No attached files.</p>}
        </section>
        <section className={css.panel}><h2>Reports</h2>
          {!item.reports.length ? <p>No reports for this resource.</p> : <ul className={css.stack}>
            {item.reports.map((report) => <li key={report.reporter_id}>
              <strong>{report.reporter_name}</strong> · <DateTime value={report.created_at} />
              <ReportReason reason={report.reason} />
            </li>)}
          </ul>}
        </section>
        <section className={css.panel}><h2>Moderation history</h2>
          <LoadFeedback {...history} />
          {history.data && <>
            <StaffList name="Moderation history" rowKey={(row) => row.id} items={history.data.items} empty="No moderation events recorded."
              columns={[
                { label: "Action", cell: (row) => label(row.action) },
                { label: "Reviewer", cell: (row) => row.actor_name || "System" },
                { label: "Reason", cell: (row) => row.reason ?? "None recorded" },
                { label: "When", cell: (row) => <DateTime value={row.created_at} /> },
              ]} />
            <Pagination value={history.data.pagination} onPage={setHistoryPage} />
          </>}
        </section>
        <DecisionForm key={item.status} item={item} admin={admin} onSuccess={() => {
          setNotice("Resource decision saved."); resource.reload(); history.reload();
        }} onRemoved={() => { setNotice("Resource permanently removed."); setRemoved(true); }} />
      </>}
    </>}
  </StaffLayout>;
}

function ReportReason({ reason }: { reason: string }) {
  try {
    const report: { category?: unknown; details?: unknown } | null = JSON.parse(reason);
    if (typeof report?.category === "string") return <>
      <p><Status value={report.category} /></p>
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
  return <div className={css.panel}>
    <h3>{file.original_name}</h3>
    <p>{new Intl.NumberFormat("en-PK").format(file.byte_size)} bytes · {file.extracted_pages} extracted pages</p>
    <p>File check <Status value={file.check_status} /> · Antivirus <Status value={file.antivirus_result} /></p>
    {file.duplicate_of_file_id && <p>Matched an existing file.</p>}
    {file.extracted_preview && <details><summary>Extracted text</summary><p>{file.extracted_preview}</p></details>}
    {allowed ? <div><button className={secondary} disabled={busy} onClick={async () => {
      setBusy(true); setError("");
      try {
        setTarget(reviewPreview ? await staffApi.preview(item.resource_id, file.id) : await api.download(item.resource_id, file.id));
        if (reviewPreview) onPreview();
      } catch (error) { setError(staffError(error)); }
      finally { setBusy(false); }
    }}>{busy ? "Preparing…" : reviewPreview ? (target ? "Refresh preview" : "Load preview") : "Get download link"}</button></div>
      : <p>Signed file access is unavailable for this format or review state.</p>}
    {error && <p className={form.error} role="alert">{error}</p>}
    {allowed && target && (reviewPreview && file.detected_format === "pdf"
      ? <iframe className={css.preview} src={target.url} title={`PDF preview of ${file.original_name}`} referrerPolicy="no-referrer" />
      : reviewPreview && image
        // eslint-disable-next-line @next/next/no-img-element
        ? <img className={css.previewImage} src={target.url} alt={`Preview of ${file.original_name}`} referrerPolicy="no-referrer" />
        : <a href={target.url} rel="noreferrer" download>Download {file.original_name}</a>)}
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
    : item.status === "hidden" ? (admin ? ["published", "archived"] : ["archived"]) : [];
  const [decision, setDecision] = useState<ReviewDecision>(options[0]);
  const [remove, setRemove] = useState(false);
  if (!options.length) return <Empty><p>No review actions are available in this state.</p></Empty>;
  const required = decision === "changes_requested" || decision === "rejected";
  return <section className={css.panel}><h2>Review decision</h2>
    <MutationForm action="Save decision" reason={required ? "required" : "optional"}
      confirm={["rejected", "hidden", "archived"].includes(decision)}
      onError={(error) => staffError(error, decision === "published" && item.is_own_upload)}
      submit={(_, reason) => staffApi.review(item.resource_id, { decision, reason: reason || undefined })} onSuccess={onSuccess}>
      <Select label="Decision" value={decision} onChange={(event) => setDecision(event.target.value as ReviewDecision)}
        options={options.map((value) => ({ value, label: item.status === "hidden" && value === "published" ? "Restore" : decisionLabels[value] }))} />
    </MutationForm>
    {admin && item.status === "hidden" && (remove
      ? <MutationForm action="Permanently remove" confirm onSuccess={onRemoved} submit={(_, reason) => staffApi.removeResource(item.resource_id, reason)} />
      : <div><button type="button" className={secondary} onClick={() => setRemove(true)}>Remove permanently</button></div>)}
  </section>;
}
