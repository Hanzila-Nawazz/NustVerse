"use client";

import { useState } from "react";
import { staffApi, type Role, type ScopeInput, type StaffUser } from "@/lib/staffApi";
import { useStaffSession } from "@/lib/staffSession";
import { useSession } from "@/lib/session";
import form from "@/components/ui/form.module.css";
import {
  Drawer, FormError, Input, LoadFeedback, MutationForm, Pagination, Select, StaffList, Status,
  formText, label, secondary, useLoad,
} from "./StaffUi";
import { catalogueChoices } from "./catalogueChoices";
import css from "./Staff.module.css";

const roles = ["student", "moderator", "administrator"] as const;
const privileged = ["moderator", "administrator"] as const;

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
  return <>
    <form className={css.toolbar} role="search" onSubmit={(event) => {
      event.preventDefault(); setQ(formText(new FormData(event.currentTarget), "q")); setPage(1);
    }}>
      <Input label="Search users" name="q" type="search" maxLength={200} placeholder="Name or email" />
      <button className={secondary}>Search</button>
    </form>
    <div className={css.toolbar}>
      <Select label="Role" value={role} options={[{ value: "", label: "All roles" }, ...roles.map((value) => ({ value, label: label(value) }))]}
        onChange={(event) => { setRole(event.target.value as Role | ""); setPage(1); }} />
      <Select label="Account status" value={suspension} options={[
        { value: "", label: "All statuses" }, { value: "active", label: "Active" }, { value: "suspended", label: "Suspended" },
      ]} onChange={(event) => { setSuspension(event.target.value); setPage(1); }} />
      <Select label="Programme" value={programme} options={[{ value: "", label: "All programmes" }, ...programmes.data ?? []]}
        onChange={(event) => { setProgramme(event.target.value); setPage(1); }} />
    </div>
    {notice && <p role="status">{notice}</p>}
    {programmes.error && <LoadFeedback {...programmes} />}
    <LoadFeedback {...list} />
    {list.data && <>
      <StaffList name="Users" items={list.data.items} rowKey={(row) => row.id} empty="No users match your filters."
        columns={[
          { label: "Name", cell: (row) => row.display_name || "Profile incomplete" },
          { label: "Email", cell: (row) => row.email },
          { label: "Programme", cell: (row) => row.programme_name ?? "Unassigned" },
          { label: "Roles", cell: (row) => <div className={form.actions}>{row.roles.map((role) => <Status key={role} value={role} />)}</div> },
          { label: "Account", cell: (row) => <Status value={row.is_suspended ? "suspended" : "active"} /> },
          { label: "Action", cell: (row) => <button className={secondary} aria-label={`Manage ${row.display_name || row.email}`} onClick={() => setSelected(row)}>Manage</button> },
        ]} />
      <Pagination value={list.data.pagination} onPage={setPage} />
    </>}
    {selected && <UserEditor row={selected} onClose={() => setSelected(undefined)} onChange={(message) => {
      setNotice(message); list.reload();
    }} />}
  </>;
}

function UserEditor({ row, onClose, onChange }: { row: StaffUser; onClose: () => void; onChange: (message: string) => void }) {
  const [user, setUser] = useState(row);
  const [notice, setNotice] = useState("");
  const [role, setRole] = useState<(typeof privileged)[number]>("moderator");
  const session = useSession();
  const { refresh } = useStaffSession();
  const ownAccount = session === user.id;
  const hasRole = user.roles.includes(role);
  const programmes = useLoad("active programmes", (signal) => catalogueChoices("programmes", signal));
  function finish(message: string) {
    setNotice(message);
    onChange(message);
    if (ownAccount) refresh();
  }

  return <Drawer title={user.display_name || user.email} onClose={onClose}>
    {notice && <p role="status">{notice}</p>}
    <section className={css.panel} aria-label="Account details">
      <p>{user.email} · {user.email_verified ? "Email verified" : "Email unverified"}</p>
      <p>{user.roles.map(label).join(", ")}</p>
      <Status value={user.is_suspended ? "suspended" : "active"} />
      {user.suspension_reason && <p>{user.suspension_reason}</p>}
    </section>
    {!ownAccount && <details className={css.panel} key={String(user.is_suspended)}>
      <summary>{user.is_suspended ? "Unsuspend account" : "Suspend account"}</summary>
      <MutationForm action={user.is_suspended ? "Unsuspend" : "Suspend"} confirm
        submit={async (_, reason) => setUser(await staffApi.suspension(user.id, !user.is_suspended, reason))}
        onSuccess={() => finish(user.is_suspended ? "Account unsuspended." : "Account suspended.")} />
    </details>}
    <details className={css.panel}><summary>Manage roles</summary>
      <MutationForm key={`${role}:${hasRole}`} action={hasRole ? "Remove role" : "Add role"} confirm
        submit={async (_, reason) => {
          if (hasRole) {
            await staffApi.revokeRole(user.id, role, reason);
            setUser({ ...user, roles: user.roles.filter((value) => value !== role),
              moderator_scopes: role === "moderator" ? [] : user.moderator_scopes });
          } else setUser(await staffApi.grantRole(user.id, role, reason));
        }} onSuccess={() => finish("Roles updated.")}>
        <Select label="Privileged role" value={role} onChange={(event) => setRole(event.target.value as typeof role)}
          options={privileged.map((value) => ({ value, label: label(value) }))} />
        <p>{hasRole ? "This role is currently assigned." : "This role is available to assign."}</p>
      </MutationForm>
    </details>
    {user.roles.includes("moderator") && <details className={css.panel}><summary>Moderator scopes</summary>
      <LoadFeedback {...programmes} />
      {programmes.data && <ScopeEditor user={user} programmes={programmes.data}
        onSave={(updated) => { setUser(updated); finish("Moderator scopes saved."); }} />}
    </details>}
  </Drawer>;
}

function ScopeEditor({ user, programmes, onSave }: {
  user: StaffUser; programmes: { label: string; value: string }[]; onSave: (user: StaffUser) => void;
}) {
  const [scopes, setScopes] = useState(() => (user.moderator_scopes ?? []).map((scope, index) => ({
    id: index, programme: scope.programme_id, year: String(scope.admission_year),
  })));
  const [nextId, setNextId] = useState(scopes.length);
  return <MutationForm action="Save scopes" confirm onSuccess={() => undefined}
    submit={async (_, reason) => {
      const values: ScopeInput[] = scopes.map((scope) => ({ programme_id: scope.programme, admission_year: Number(scope.year) }));
      if (new Set(values.map((scope) => `${scope.programme_id}:${scope.admission_year}`)).size !== values.length) {
        throw new FormError("Each programme and admission year must be unique.");
      }
      onSave(await staffApi.scopes(user.id, values, reason));
    }}>
    {scopes.map((scope, index) => <fieldset key={scope.id} className={css.panel}>
      <legend>Scope {index + 1}</legend>
      <Select label="Programme" value={scope.programme} required
        options={[
          { value: "", label: "Select a programme" },
          ...(scope.programme && !programmes.some((option) => option.value === scope.programme)
            ? [{ value: scope.programme, label: user.moderator_scopes?.find((item) => item.programme_id === scope.programme)?.programme_name ?? "Inactive programme" }] : []),
          ...programmes,
        ]}
        onChange={(event) => setScopes((items) => items.map((item) => item.id === scope.id ? { ...item, programme: event.target.value } : item))} />
      <Input label="Admission year" type="number" min={1900} max={9999} required value={scope.year}
        onChange={(event) => setScopes((items) => items.map((item) => item.id === scope.id ? { ...item, year: event.target.value } : item))} />
      <button className={secondary} type="button" onClick={() => setScopes((items) => items.filter((item) => item.id !== scope.id))}>Remove scope</button>
    </fieldset>)}
    {!scopes.length && <p>No moderator scopes selected.</p>}
    <div><button className={secondary} disabled={scopes.length >= 100} type="button" onClick={() => {
      setScopes((items) => [...items, { id: nextId, programme: "", year: "" }]);
      setNextId(nextId + 1);
    }}>Add scope</button></div>
  </MutationForm>;
}
