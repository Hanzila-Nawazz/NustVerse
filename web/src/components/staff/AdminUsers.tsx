"use client";

import { useState } from "react";
import { staffApi, type Role, type ScopeInput, type StaffUser } from "@/lib/staffApi";
import { useStaffSession } from "@/lib/staffSession";
import { can, reviewRoleCodes } from "@/lib/permissions";
import { useSession } from "@/lib/session";
import { surface } from "@/components/surface/Surface";
import {
  ComboSelect, Drawer, FormError, Input, LoadFeedback, MutationForm, Pagination, SearchBox, Select, StaffCard, StaffList, Status,
  label, secondary, small, useLoad,
} from "./StaffUi";
import { catalogueChoices } from "./catalogueChoices";
import { ClearFilters } from "./ClearFilters";
import css from "./Staff.module.css";

const fallbackRoles: { value: string; label: string }[] = ["student", "moderator", "administrator"].map((value) => ({ value, label: label(value) }));

/** Every role an administrator can pick, custom ones included. Falls back to the built-in roles if the list fails. */
function useRoleOptions() {
  const list = useLoad("role options", async (signal) => (await staffApi.roles(signal)).items);
  return {
    options: list.data?.map((role) => ({ value: role.code, label: role.name })) ?? fallbackRoles,
    // Holders of these roles can have moderator scopes: the built-in moderator and any role with review access.
    reviewCodes: reviewRoleCodes(list.data),
  };
}

export function AdminUsers() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [role, setRole] = useState<Role | "">("");
  const [suspension, setSuspension] = useState("");
  const [programme, setProgramme] = useState("");
  const [selected, setSelected] = useState<StaffUser>();
  const [notice, setNotice] = useState("");
  const list = useLoad(`${page}:${q}:${role}:${suspension}:${programme}`, (signal) => staffApi.users({
    page, q, role: role || undefined, programme_id: programme,
    is_suspended: suspension ? suspension === "suspended" : undefined,
  }, signal));
  const programmes = useLoad("programmes", (signal) => catalogueChoices("programmes", signal));
  const { options: roleOptions, reviewCodes } = useRoleOptions();
  const roleName = (code: string) => roleOptions.find((option) => option.value === code)?.label ?? label(code);
  return <StaffCard icon="users" title="Users" explain="admin.users" sub={q ? `Results for “${q}”` : "Everyone with a NustVerse account"}
    actions={<SearchBox label="Search users" explain="admin.users-search" placeholder="Name or email" onSearch={(value) => { setQ(value); setPage(1); }} />}>
    <div className={css.toolbar}>
      <Select label="Role" explain="admin.users-role" value={role} options={[{ value: "", label: "All roles" }, ...roleOptions]}
        onChange={(event) => { setRole(event.target.value as Role | ""); setPage(1); }} />
      <Select label="Account status" explain="admin.users-status" value={suspension} options={[
        { value: "", label: "All statuses" }, { value: "active", label: "Active" }, { value: "suspended", label: "Suspended" },
      ]} onChange={(event) => { setSuspension(event.target.value); setPage(1); }} />
      <ComboSelect label="Programme" explain="admin.users-programme" listLabel="Programmes" value={programme} options={programmes.data ?? []}
        emptyLabel="All programmes" onChange={(next) => { setProgramme(next); setPage(1); }} />
      <ClearFilters show={!!role || !!suspension || !!programme}
        onClear={() => { setRole(""); setSuspension(""); setProgramme(""); setPage(1); }} />
    </div>
    {notice && <p className={surface.note} role="status">{notice}</p>}
    <LoadFeedback {...list} also={[programmes]} />
    {list.data && <>
      <StaffList name="Users" items={list.data.items} rowKey={(row) => row.id} empty="No users match your filters." onOpen={setSelected}
        columns={[
          { label: "Name", explain: "admin.users-col-name", cell: (row) => row.display_name || "Profile incomplete" },
          { label: "Email", explain: "admin.users-col-email", cell: (row) => row.email, nowrap: true },
          { label: "Programme", explain: "admin.users-col-programme", cell: (row) => row.programme_name ?? "Unassigned", width: "12rem" },
          { label: "Roles", explain: "admin.users-col-roles", cell: (row) => <div className={css.dots}>{row.roles.map((role) => <Status key={role} value={role} name={roleName(role)} />)}</div> },
          { label: "Account", explain: "admin.users-col-account", cell: (row) => <Status value={row.is_suspended ? "suspended" : "active"} />, nowrap: true },
          { label: "Action", explain: "admin.users-col-action", cell: (row) => <button className={small} aria-label={`Manage ${row.display_name || row.email}`} onClick={() => setSelected(row)}>Manage</button>, nowrap: true },
        ]} />
      <Pagination value={list.data.pagination} onPage={setPage} />
    </>}
    {selected && <UserEditor row={selected} roleOptions={roleOptions} reviewCodes={reviewCodes} onClose={() => setSelected(undefined)} onStale={list.reload} onChange={(message) => {
      setNotice(message); list.reload();
    }} />}
  </StaffCard>;
}

function UserEditor({ row, roleOptions, reviewCodes, onClose, onChange, onStale }: {
  row: StaffUser; roleOptions: { value: string; label: string }[]; reviewCodes: Set<string>; onClose: () => void; onChange: (message: string) => void;
  onStale: () => void;
}) {
  const [user, setUser] = useState(row);
  const [notice, setNotice] = useState("");
  const assignable = roleOptions.filter((option) => option.value !== "student");
  // Every role is a checkbox; saving grants the newly ticked and removes the unticked in one go.
  const [picked, setPicked] = useState<Set<string>>(() => new Set(row.roles));
  const roleName = (code: string) => roleOptions.find((option) => option.value === code)?.label ?? label(code);
  const session = useSession();
  const { refresh, permissions } = useStaffSession();
  const canEdit = can(permissions, "users", "edit");
  // Role grants stay with built-in administrators on the server too.
  const canGrant = !!permissions?.is_admin;
  const reviewer = user.roles.some((code) => reviewCodes.has(code));
  const ownAccount = session === user.id;
  const toGrant = assignable.filter((option) => picked.has(option.value) && !user.roles.includes(option.value)).map((option) => option.value as Role);
  const toRevoke = user.roles.filter((code) => code !== "student" && !picked.has(code)) as Role[];
  const changed = toGrant.length + toRevoke.length > 0;
  const programmes = useLoad("active programmes", (signal) => catalogueChoices("programmes", signal));
  function finish(message: string) {
    setNotice(message);
    onChange(message);
    if (ownAccount) refresh();
  }

  return <Drawer title={user.display_name || user.email} onClose={onClose}>
    {notice && <p className={surface.note} role="status">{notice}</p>}
    <dl className={css.meta} data-explain="admin.user-details" aria-label="Account details">
      <div><dt>Email</dt><dd>{user.email}<br /><span className={surface.muted}>{user.email_verified ? "Verified" : "Not verified"}</span></dd></div>
      <div><dt>Roles</dt><dd>{user.roles.map(roleName).join(", ")}</dd></div>
      <div><dt>Account</dt><dd><Status value={user.is_suspended ? "suspended" : "active"} /></dd></div>
      {user.suspension_reason && <div><dt>Suspension reason</dt><dd>{user.suspension_reason}</dd></div>}
    </dl>
    {!ownAccount && canEdit && <details className={css.panel} data-explain="admin.user-suspend" key={String(user.is_suspended)}>
      <summary>{user.is_suspended ? "Unsuspend account" : "Suspend account"}</summary>
      <MutationForm explain="admin.user-suspend-save" action={user.is_suspended ? "Unsuspend" : "Suspend"} confirm
        submit={async (_, reason) => setUser(await staffApi.suspension(user.id, !user.is_suspended, reason))}
        onSuccess={() => finish(user.is_suspended ? "Account unsuspended." : "Account suspended.")} />
    </details>}
    {canGrant && <details className={css.panel} data-explain="admin.user-roles"><summary>Manage roles</summary>
      <MutationForm key={user.roles.join(",")} explain="admin.user-roles-save" action="Save roles" confirm
        submit={async (_, reason) => {
          if (!changed) throw new FormError("Tick or untick a role first.");
          let next = user;
          for (const code of toGrant) next = await staffApi.grantRole(user.id, code, reason);
          let roles = next.roles;
          for (const code of toRevoke) {
            await staffApi.revokeRole(user.id, code, reason);
            roles = roles.filter((value) => value !== code);
          }
          setUser({ ...next, roles,
            moderator_scopes: roles.some((code) => reviewCodes.has(code)) ? next.moderator_scopes : [] });
        }} onSuccess={() => finish("Roles updated.")}>
        <fieldset className={css.roleChecks}>
          <legend>Roles</legend>
          <label className={css.roleCheck} data-explain="admin.user-role-student"><input type="checkbox" checked disabled /> Student <span className={surface.muted}>(everyone)</span></label>
          {assignable.map((option) => <label key={option.value} className={css.roleCheck} data-explain="admin.user-role-check">
            <input type="checkbox" checked={picked.has(option.value)}
              onChange={(event) => setPicked((current) => {
                const next = new Set(current);
                if (event.target.checked) next.add(option.value); else next.delete(option.value);
                return next;
              })} />
            {option.label}
          </label>)}
        </fieldset>
        {changed && <p className={surface.muted}>
          {[toGrant.length ? `Adds ${toGrant.map(roleName).join(", ")}` : "", toRevoke.length ? `Removes ${toRevoke.map(roleName).join(", ")}` : ""].filter(Boolean).join(". ")}.
        </p>}
      </MutationForm>
    </details>}
    {reviewer && canEdit && <details className={css.panel} data-explain="admin.user-scopes"><summary>Review scopes</summary>
      <LoadFeedback {...programmes} />
      {programmes.data && <ScopeEditor user={user} programmes={programmes.data} onStale={onStale}
        onSave={(updated) => { setUser(updated); finish("Review scopes saved."); }} />}
    </details>}
  </Drawer>;
}

function ScopeEditor({ user, programmes, onSave, onStale }: {
  user: StaffUser; programmes: { label: string; value: string }[]; onSave: (user: StaffUser) => void; onStale: () => void;
}) {
  const [scopes, setScopes] = useState(() => (user.moderator_scopes ?? []).map((scope, index) => ({
    id: index, programme: scope.programme_id, year: String(scope.admission_year),
  })));
  const [nextId, setNextId] = useState(scopes.length);
  return <MutationForm explain="admin.user-scopes-save" action="Save scopes" confirm onSuccess={() => undefined} onStale={onStale}
    submit={async (_, reason) => {
      const values: ScopeInput[] = scopes.map((scope) => ({ programme_id: scope.programme, admission_year: Number(scope.year) }));
      if (values.some((scope) => !scope.programme_id)) throw new FormError("Choose a programme for each scope.");
      if (new Set(values.map((scope) => `${scope.programme_id}:${scope.admission_year}`)).size !== values.length) {
        throw new FormError("Each programme and admission year must be unique.");
      }
      onSave(await staffApi.scopes(user.id, values,
        (user.moderator_scopes ?? []).map(({ programme_id, admission_year }) => ({ programme_id, admission_year })), reason));
    }}>
    {scopes.map((scope, index) => <fieldset key={scope.id} className={css.panel} data-explain="admin.scope-row">
      <legend>Scope {index + 1}</legend>
      <ComboSelect label="Programme" explain="admin.scope-programme" listLabel="Programmes" value={scope.programme} required emptyLabel="Select a programme"
        options={[
          ...(scope.programme && !programmes.some((option) => option.value === scope.programme)
            ? [{ value: scope.programme, label: user.moderator_scopes?.find((item) => item.programme_id === scope.programme)?.programme_name ?? "Inactive programme" }] : []),
          ...programmes,
        ]}
        onChange={(next) => setScopes((items) => items.map((item) => item.id === scope.id ? { ...item, programme: next } : item))} />
      <Input label="Admission year" explain="admin.scope-year" type="number" min={1900} max={9999} required value={scope.year}
        onChange={(event) => setScopes((items) => items.map((item) => item.id === scope.id ? { ...item, year: event.target.value } : item))} />
      <button className={secondary} type="button" data-explain="admin.scope-remove" onClick={() => setScopes((items) => items.filter((item) => item.id !== scope.id))}>Remove scope</button>
    </fieldset>)}
    {!scopes.length && <p className={surface.muted}>No moderator scopes selected.</p>}
    <div><button className={secondary} data-explain="admin.scope-add" disabled={scopes.length >= 100} type="button" onClick={() => {
      setScopes((items) => [...items, { id: nextId, programme: "", year: "" }]);
      setNextId(nextId + 1);
    }}>Add scope</button></div>
  </MutationForm>;
}
