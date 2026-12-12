"use client";

import { useState } from "react";
import type { CataloguePayload, CatalogueRow, CatalogueSection, Seen } from "@/lib/staffApi";
import { staffApi } from "@/lib/staffApi";
import { can } from "@/lib/permissions";
import { usePermissions } from "@/lib/staffSession";
import { AdminIcon, type AdminIconName } from "@/components/admin/AdminIcon";
import { surface } from "@/components/surface/Surface";
import {
  Drawer, FormError, Input, LoadFeedback, MutationForm, Pagination, SearchBox, Select, StaffCard, StaffList,
  Status, Textarea, formText, primary, small, useLoad, ComboSelect } from "./StaffUi";
import { catalogueChoices, catalogueLabel } from "./catalogueChoices";
import { ClearFilters } from "./ClearFilters";
import css from "./Staff.module.css";

type FieldSpec = {
  name: string; label: string; max?: number; min?: number; pattern?: string;
  fixed?: boolean; optional?: boolean; options?: string[]; choices?: CatalogueSection;
  multiple?: boolean; textarea?: boolean;
  /** Key of the focus mode text in lib/explain. */
  explain: string;
};
const name: FieldSpec = { name: "name", label: "Name", max: 200, explain: "admin.field.name" };
const description: FieldSpec = { name: "description", label: "Description", max: 10000, optional: true, textarea: true, explain: "admin.field.description" };
const school: FieldSpec = { name: "school_id", label: "School", choices: "schools", fixed: true, explain: "admin.field.school" };
const upperCode = "[A-Z0-9]+(-[A-Z0-9]+)*";
const fields: Record<CatalogueSection, FieldSpec[]> = {
  campuses: [{ name: "code", label: "Campus code", max: 60, pattern: upperCode, fixed: true, explain: "admin.field.campus-code" }, name,
    { name: "city", label: "City", max: 200, explain: "admin.field.city" },
    { name: "location", label: "Location", max: 500, optional: true, explain: "admin.field.location" }],
  schools: [{ name: "campus_id", label: "Campus", choices: "campuses", fixed: true, explain: "admin.field.campus" },
    name, { name: "abbreviation", label: "Abbreviation", max: 60, pattern: upperCode, explain: "admin.field.abbreviation" }],
  programmes: [school, name, { name: "duration_years", label: "Duration in years", min: 1, max: 32767, explain: "admin.field.duration" }],
  courses: [school, { name: "code", label: "Course code", max: 80, pattern: "[A-Za-z0-9][A-Za-z0-9\\s\\-]*", explain: "admin.field.course-code" },
    { name: "title", label: "Title", max: 200, explain: "admin.field.course-title" }],
  offerings: [{ name: "course_id", label: "Course", choices: "courses", fixed: true, explain: "admin.field.course" },
    { name: "term_id", label: "Term", choices: "terms", optional: true, explain: "admin.field.term" },
    { name: "instructor_id", label: "Instructor", choices: "instructors", optional: true, explain: "admin.field.instructor" }],
  instructors: [name, description, { name: "school_ids", label: "Schools", choices: "schools", multiple: true, fixed: true, optional: true, explain: "admin.field.schools" }],
  terms: [{ name: "season", label: "Season", options: ["Spring", "Summer", "Fall", "Winter"], explain: "admin.field.season" },
    { name: "year", label: "Year", min: 1, max: 9999, explain: "admin.field.year" }],
  tags: [{ ...name, max: 60 }],
  "resource-types": [name, description],
  domains: [{ name: "domain", label: "Email domain", max: 253, fixed: true, pattern: "[A-Za-z0-9]+[A-Za-z0-9.\\-]*\\.[A-Za-z0-9]+", explain: "admin.field.domain" },
    { ...school, fixed: false, optional: true, explain: "admin.field.domain-school" }],
};
const searchable = new Set<CatalogueSection>(["courses", "instructors", "tags"]);
const activeSections = new Set<CatalogueSection>(["campuses", "schools", "programmes", "courses", "instructors", "tags", "resource-types", "domains"]);

function record(row?: CatalogueRow) {
  return (row ?? {}) as Record<string, string | number | boolean | string[] | undefined>;
}

function seen(names: string[], values: ReturnType<typeof record>): Seen {
  return Object.fromEntries(names.map((field) => {
    const value = values[field];
    return [field, value === undefined || Array.isArray(value) ? null : value];
  }));
}

export function AdminCatalogue({ section, title, icon }: { section: CatalogueSection; title: string; icon: AdminIconName }) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [parent, setParent] = useState("");
  const [editor, setEditor] = useState<{ mode: "create" } | { mode: "edit" | "active" | "links" | "merge"; row: CatalogueRow }>();
  const [notice, setNotice] = useState("");
  const filter = section === "schools" ? { section: "campuses", name: "Campus", key: "campus_id" } as const
    : section === "programmes" || section === "courses" || section === "instructors"
      ? { section: "schools", name: "School", key: "school_id" } as const
      : section === "offerings" ? { section: "courses", name: "Course", key: "course_id" } as const : undefined;
  const parents = useLoad(section, (signal) => filter
    ? catalogueChoices(filter.section, signal, { include_inactive: true }) : Promise.resolve([]));
  const list = useLoad(`${section}:${page}:${q}:${parent}`, (signal) => staffApi.catalogue(section, {
    page, q: q || undefined, include_inactive: ["domains", "terms"].includes(section) ? undefined : true,
    ...(filter && parent ? { [filter.key]: parent } : {}),
  }, signal));
  const schools = useLoad(section, (signal) => section === "domains"
    ? catalogueChoices("schools", signal, { include_inactive: true }) : Promise.resolve([]));
  const hasLinks = section === "courses" || section === "instructors";
  const permissions = usePermissions();
  const canEdit = can(permissions, "catalogue", "edit");
  const canRemove = can(permissions, "catalogue", "remove");
  const onSaved = (text: string) => {
    setEditor(undefined);
    setNotice(text);
    list.reload();
  };
  const actions = <>
    {filter && <select className={`${surface.select} ${css.headSelect}`} data-explain="admin.cat-filter" aria-label={`Filter by ${filter.name.toLowerCase()}`}
      value={parent} onChange={(event) => { setParent(event.target.value); setPage(1); }}>
      {[{ value: "", label: `All ${filter.section}` }, ...parents.data ?? []].map((option) =>
        <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>}
    {filter && <ClearFilters show={!!parent} onClear={() => { setParent(""); setPage(1); }} />}
    {searchable.has(section) && <SearchBox label={`Search ${title.toLowerCase()}`} explain="admin.cat-search" onSearch={(value) => { setQ(value); setPage(1); }} />}
    {canEdit && <button className={`${primary} ${surface.small}`} data-explain="admin.cat-add" onClick={() => setEditor({ mode: "create" })}>
      <AdminIcon name="plus" size={15} />Add
    </button>}
  </>;
  return <StaffCard icon={icon} title={title} actions={actions} explain={`admin.section.${section}`}
    sub={list.data ? `${list.data.items.length}${list.data.pagination.has_more ? "+" : ""} shown${q ? ` for “${q}”` : ""}` : "Loading"}>
    {notice && <p className={surface.note} role="status">{notice}</p>}
    <LoadFeedback {...list} also={[parents, schools]} />
    {list.data && <>
      <StaffList name={title} items={list.data.items} rowKey={(row) => row.id} empty={`No ${title.toLowerCase()} found.`}
        onOpen={canEdit ? (row) => setEditor({ mode: "edit", row }) : undefined}
        columns={[
          { label: "Entry", explain: "admin.cat-col-entry", cell: catalogueLabel },
          ...catalogueColumns(section, schools.data ?? []),
          ...(activeSections.has(section) ? [{
            label: "Status", explain: "admin.cat-col-status", nowrap: true, cell: (row: CatalogueRow) => <Status value={("is_active" in row && row.is_active) ? "active" : "inactive"} />,
          }] : []),
          ...(canEdit || (hasLinks && canRemove) ? [{ label: "Actions", explain: "admin.cat-col-actions", nowrap: true, cell: (row: CatalogueRow) => <div className={css.actions}>
            {canEdit && <button className={small} data-explain="admin.cat-edit" aria-label={`Edit ${catalogueLabel(row)}`} onClick={() => setEditor({ mode: "edit", row })}>Edit</button>}
            {hasLinks && <button className={small} data-explain="admin.cat-links" onClick={() => setEditor({ mode: "links", row })}>Links</button>}
            {canEdit && section === "offerings" && <button className={small} data-explain="admin.cat-merge" onClick={() => setEditor({ mode: "merge", row })}>Merge</button>}
            {canEdit && "is_active" in row && <button className={small} data-explain="admin.cat-activate" onClick={() => setEditor({ mode: "active", row })}>{row.is_active ? "Deactivate" : "Activate"}</button>}
          </div> }] : []),
        ]} />
      <Pagination value={list.data.pagination} onPage={setPage} />
    </>}
    {editor && <Drawer title={editor.mode === "create" ? `Add to ${title.toLowerCase()}` : catalogueLabel(editor.row)}
      onClose={() => setEditor(undefined)}>
      {(editor.mode === "create" || editor.mode === "edit") && <CatalogueEditor section={section}
        row={editor.mode === "edit" ? editor.row : undefined} onSaved={() => onSaved("Catalogue entry saved.")} onStale={list.reload} />}
      {editor.mode === "active" && "is_active" in editor.row && <Activation section={section} row={editor.row}
        onSaved={() => onSaved("Catalogue status updated.")} onStale={list.reload} />}
      {editor.mode === "links" && (section === "courses" || section === "instructors") && <CatalogueLinks section={section}
        id={editor.row.id} onChanged={list.reload} canEdit={canEdit} canRemove={canRemove} schoolIds={"school_ids" in editor.row ? editor.row.school_ids ?? [] : []} />}
      {editor.mode === "merge" && "course_id" in editor.row && <MergeOffering row={editor.row}
        onSaved={() => onSaved("Offerings merged.")} />}
    </Drawer>}
  </StaffCard>;
}

function catalogueColumns(section: CatalogueSection, schools: { value: string; label: string }[]) {
  switch (section) {
    case "campuses": return [
      { label: "City", explain: "admin.cat-col-city", cell: (row: CatalogueRow) => "city" in row ? row.city : null },
      { label: "Location", explain: "admin.cat-col-location", cell: (row: CatalogueRow) => "location" in row ? row.location : null },
    ];
    case "schools": return [{ label: "Campus", explain: "admin.cat-col-campus", cell: (row: CatalogueRow) => "campus_code" in row ? row.campus_code : null }];
    case "programmes": return [
      { label: "School", explain: "admin.cat-col-school", cell: (row: CatalogueRow) => "school_abbreviation" in row ? row.school_abbreviation : null },
      { label: "Years", explain: "admin.cat-col-years", cell: (row: CatalogueRow) => "duration_years" in row ? row.duration_years : null },
    ];
    case "courses": return [{ label: "School", explain: "admin.cat-col-school", cell: (row: CatalogueRow) => "school_abbreviation" in row ? row.school_abbreviation : null }];
    case "domains": return [{ label: "School", explain: "admin.cat-col-school", cell: (row: CatalogueRow) => "domain" in row && row.school_id
      ? schools.find((item) => item.value === row.school_id)?.label ?? row.school_id : "Any school" }];
    default: return [];
  }
}

function CatalogueEditor({ section, row, onSaved, onStale }: {
  section: CatalogueSection; row?: CatalogueRow; onSaved: () => void; onStale: () => void;
}) {
  const specs = fields[section].filter((field) => !row || !field.fixed);
  const values = record(row);
  const choices = useLoad(section, async (signal) => new Map(await Promise.all(specs.flatMap((field) =>
    field.choices ? [catalogueChoices(field.choices, signal).then((items) => [field.name, items] as const)] : []))));
  return <>
    <LoadFeedback {...choices} />
    {choices.data && <MutationForm explain="admin.cat-save" action={row ? "Save changes" : "Create entry"} onSuccess={onSaved} onStale={onStale} submit={(data, reason) => {
      const body: CataloguePayload = { reason };
      for (const field of specs) {
        const value = formText(data, field.name);
        const old = values[field.name];
        if (field.multiple) {
          const linked = data.getAll(field.name).map(String);
          if (linked.length > 100) throw new FormError("Select up to 100 schools.");
          body[field.name] = linked;
        } else if (!value && !field.optional) {
          throw new FormError(`Enter ${field.label.toLowerCase()}.`);
        } else if (!row || value !== String(old ?? "")) {
          if (value) body[field.name] = field.min !== undefined ? Number(value) : value;
          else if (row && section === "domains") body.clear_school = true;
          else if (row) body[field.name] = null;
        }
      }
      if (row && Object.keys(body).length === 1) throw new FormError("Change at least one field before saving.");
      if (row) body.expected = seen(specs.filter((field) => !field.multiple).map((field) => field.name), values);
      return staffApi.saveCatalogue(section, body, row?.id);
    }}>
      {specs.map((field) => {
        const value = values[field.name];
        const options = choices.data?.get(field.name) ?? field.options?.map((option) => ({ value: option, label: option }));
        if (field.multiple) return <fieldset key={field.name} className={css.panel} data-explain={field.explain}>
          <legend>{field.label}</legend>
          {options?.map((option) => <label key={option.value}>
            <input type="checkbox" name={field.name} value={option.value} /> {option.label}
          </label>)}
          {!options?.length && <p>No schools available.</p>}
        </fieldset>;
        if (options) return <Select key={field.name} name={field.name} label={field.label} explain={field.explain} defaultValue={String(value ?? "")}
          required={!field.optional} options={[
            { value: "", label: field.optional ? "None" : "Select an option" },
            ...(typeof value === "string" && !options.some((option) => option.value === value)
              ? [{ value, label: "Current selection (inactive)" }] : []), ...options,
          ]} />;
        if (field.textarea) return <Textarea key={field.name} name={field.name} label={field.label} explain={field.explain}
          maxLength={field.max} defaultValue={String(value ?? "")} required={!field.optional} />;
        return <Input key={field.name} name={field.name} label={field.label} explain={field.explain} defaultValue={String(value ?? "")}
          required={!field.optional} type={field.min === undefined ? "text" : "number"}
          min={field.min} max={field.min !== undefined ? field.max : undefined}
          maxLength={field.min === undefined ? field.max : undefined} pattern={field.pattern} />;
      })}
    </MutationForm>}
  </>;
}

function Activation({ section, row, onSaved, onStale }: {
  section: CatalogueSection; row: CatalogueRow & { is_active: boolean }; onSaved: () => void; onStale: () => void;
}) {
  return <MutationForm explain="admin.cat-activate-save" action={row.is_active ? "Deactivate" : "Activate"} confirm={row.is_active} onSuccess={onSaved} onStale={onStale}
    submit={(_, reason) => staffApi.saveCatalogue(section, {
      is_active: !row.is_active, expected: { is_active: row.is_active }, reason,
    }, row.id)} />;
}

function MergeOffering({ row, onSaved }: { row: CatalogueRow<"offerings">; onSaved: () => void }) {
  const targets = useLoad(row.id, (signal) => catalogueChoices("offerings", signal, { course_id: row.course_id, include_inactive: true }));
  const options = targets.data?.filter((target) => target.value !== row.id) ?? [];
  return <>
    <p className={surface.muted} data-explain="admin.cat-merge-note">Merge into another offering for this course. Its resources will move to the selected offering.</p>
    <LoadFeedback {...targets} />
    {targets.data && (options.length
      ? <MutationForm explain="admin.cat-merge-save" action="Merge offerings" confirm onSuccess={onSaved}
        submit={(data, reason) => staffApi.mergeOfferings(row.id, formText(data, "target"), reason)}>
        <Select label="Target offering" explain="admin.cat-merge-target" name="target" required defaultValue="" options={[{ value: "", label: "Select an offering" }, ...options]} />
      </MutationForm> : <p>No other offerings exist for this course.</p>)}
  </>;
}

function CatalogueLinks({ section, id, schoolIds, onChanged, canEdit, canRemove }: {
  section: "courses" | "instructors"; id: string; schoolIds: string[]; onChanged: () => void; canEdit: boolean; canRemove: boolean;
}) {
  const [linkedSchools, setLinkedSchools] = useState(schoolIds);
  const [linkTarget, setLinkTarget] = useState("");
  const [notice, setNotice] = useState("");
  const relation = section === "courses" ? "programmes" : "schools";
  const detail = useLoad(id, (signal) => section === "courses" ? staffApi.course(id, signal) : Promise.resolve(undefined));
  const options = useLoad(relation, (signal) => catalogueChoices(relation, signal, { include_inactive: true }));
  const linked = section === "courses" ? detail.data?.programmes.map((programme) => programme.id) ?? [] : linkedSchools;
  const links = linked.map((value) => ({ value, label: options.data?.find((option) => option.value === value)?.label ?? value }));
  function update(message: string) {
    setNotice(message);
    detail.reload();
    onChanged();
  }
  return <>
    {notice && <p className={surface.note} role="status">{notice}</p>}
    <LoadFeedback {...detail} busy={detail.busy || options.busy} also={[options]} />
    {detail.data && <section className={css.panel} data-explain="admin.links-aliases"><h3>Course aliases</h3>
      <LinkRemovals options={detail.data.aliases.map((alias) => ({ value: alias.id, label: alias.alias }))}
        onRemove={(target, reason) => staffApi.unlink(id, "aliases", target, reason)} onSaved={() => update("Alias removed.")} canRemove={canRemove} />
      {canEdit && <MutationForm explain="admin.alias-add" action="Add alias" onSuccess={() => update("Alias added.")}
        submit={(data, reason) => {
          const alias = formText(data, "alias");
          if (!alias) throw new FormError("Enter an alias.");
          return staffApi.link(id, { relation: "aliases", alias, reason });
        }}>
        <Input label="Alias" explain="admin.alias-name" name="alias" required maxLength={200} />
      </MutationForm>}
    </section>}
    {options.data && (section === "instructors" || detail.data) && <section className={css.panel} data-explain="admin.links-linked">
      <h3>{relation === "schools" ? "Linked schools" : "Linked programmes"}</h3>
      <LinkRemovals options={links} onRemove={async (target, reason) => {
        await staffApi.unlink(id, relation, target, reason);
        if (relation === "schools") setLinkedSchools((items) => items.filter((item) => item !== target));
      }} onSaved={() => update("Link removed.")} canRemove={canRemove} />
      {canEdit && <MutationForm key={linkTarget ? "picked" : "empty"} explain="admin.link-add" action="Add link" onSuccess={() => { setLinkTarget(""); update("Link added."); }}
        submit={async (data, reason) => {
          const target = formText(data, "target");
          if (relation === "schools") {
            await staffApi.link(id, { relation, school_id: target, reason });
            setLinkedSchools((items) => [...items, target]);
          } else await staffApi.link(id, { relation, programme_id: target, reason });
        }}>
        <ComboSelect label={relation === "schools" ? "School to link" : "Programme to link"} explain="admin.link-target" required value={linkTarget}
          onChange={setLinkTarget} emptyLabel="Select an option"
          options={options.data.filter((option) => !linked.includes(option.value))} />
        <input type="hidden" name="target" value={linkTarget} />
      </MutationForm>}
    </section>}
  </>;
}

function LinkRemovals({ options, onRemove, onSaved, canRemove }: {
  options: { value: string; label: string }[]; onRemove: (target: string, reason: string) => Promise<unknown>; onSaved: () => void; canRemove: boolean;
}) {
  if (!options.length) return <p className={surface.muted}>No entries linked.</p>;
  if (!canRemove) return <ul className={css.stack}>{options.map((option) => <li key={option.value}>{option.label}</li>)}</ul>;
  return <ul className={css.stack}>{options.map((option) => <li key={option.value}>
    <details className={css.panel} data-explain="admin.link-remove"><summary>{option.label}</summary>
      <MutationForm explain="admin.link-remove-save" action="Remove link" confirm onSuccess={onSaved} submit={(_, reason) => onRemove(option.value, reason)} />
    </details>
  </li>)}</ul>;
}
