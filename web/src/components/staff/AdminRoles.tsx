"use client";

import { useState } from "react";
import { AdminIcon } from "@/components/admin/AdminIcon";
import { surface } from "@/components/surface/Surface";
import type { RolePermission, RoleSummary } from "@/lib/api-types";
import {
  countPermissions, grantedPermissions, permissionActions, permissionGrid, roleModules, setAllPermissions,
} from "@/lib/roles";
import { ApiError } from "@/lib/api";
import { staffApi, staffError, type StaffUser } from "@/lib/staffApi";
import { usePermissions } from "@/lib/staffSession";
import {
  Drawer, Empty, Input, LoadFeedback, MutationForm, Pagination, StaffCard, StaffList, Status, Textarea,
  formText, primary, secondary, small, useLoad,
} from "./StaffUi";
import css from "./Staff.module.css";
import roles from "./AdminRoles.module.css";

const totalCells = roleModules.length * permissionActions.length;

export function AdminRoles() {
  const list = useLoad("roles", staffApi.roles);
  const [editing, setEditing] = useState<RoleSummary | "new">();
  const [deleting, setDeleting] = useState<RoleSummary>();
  const [members, setMembers] = useState<RoleSummary>();
  const [notice, setNotice] = useState("");
  // Role definitions and grants stay with built-in administrators; others see the list read-only.
  const manage = !!usePermissions()?.is_admin;
  function done(message: string) {
    setNotice(message);
    list.reload();
  }

  return <StaffCard icon="role" title="Roles" explain="admin.roles" sub="Built-in roles and custom roles with chosen permissions"
    actions={manage ? <button type="button" className={primary} data-explain="admin.role-add" onClick={() => setEditing("new")}>
      <AdminIcon name="plus" size={16} />Add role
    </button> : undefined}>
    {notice && <p className={surface.note} role="status">{notice}</p>}
    <LoadFeedback {...list} />
    {list.data && <StaffList name="Roles" items={list.data.items} rowKey={(row) => row.code} empty="No roles found." onOpen={setEditing}
      columns={[
        { label: "Role", explain: "admin.role-col-role", width: "14rem", cell: (row) => <div className={roles.name}>
          <button type="button" className={roles.nameButton} onClick={() => setEditing(row)}
            aria-label={`${row.is_system ? "View" : "Open"} ${row.name}`}>{row.name}</button>
          {row.is_system && <span className={roles.builtIn} data-explain="admin.role-builtin"><AdminIcon name="lock" size={14} />Built-in</span>}
          {row.description && <span className={surface.muted}>{row.description}</span>}
        </div> },
        { label: "Permissions", explain: "admin.role-col-permissions", nowrap: true, cell: (row) => <span className={surface.mono}>
          {countPermissions(row.permissions)} of {totalCells}</span> },
        { label: "Users", explain: "admin.role-col-users", nowrap: true, cell: (row) => <button type="button" className={surface.link}
          aria-label={`Show users with ${row.name}`} onClick={() => setMembers(row)}>
          {row.user_count.toLocaleString("en-PK")} {row.user_count === 1 ? "user" : "users"}
        </button> },
        // Built-in roles cannot change; the lock and "Built-in" line already say so, so they get no actions.
        ...(manage ? [{ label: "Actions", explain: "admin.role-col-actions", nowrap: true, cell: (row: RoleSummary) => row.is_system ? null : <div className={css.actions}>
          <button type="button" className={surface.iconButton} data-explain="admin.role-edit" aria-label={`Edit ${row.name}`} title="Edit"
            onClick={() => setEditing(row)}><AdminIcon name="edit" size={16} /></button>
          <button type="button" className={surface.iconButton} data-explain="admin.role-delete" aria-label={`Delete ${row.name}`} title="Delete"
            onClick={() => setDeleting(row)}><AdminIcon name="trash" size={16} /></button>
        </div> }] : []),
      ]} />}
    {editing && <RoleEditor role={editing === "new" ? undefined : editing} readOnly={!manage} onClose={() => setEditing(undefined)} onStale={list.reload}
      onSaved={(role, created) => { setEditing(undefined); done(`${created ? "Created" : "Saved"} ${role.name}.`); }} />}
    {deleting && <Drawer title={`Delete ${deleting.name}`} onClose={() => setDeleting(undefined)}>
      {deleting.user_count > 0 && <p className={surface.muted}>
        {deleting.user_count === 1 ? "1 user still holds" : `${deleting.user_count} users still hold`} this role.
        Remove it from every user before deleting it.</p>}
      <MutationForm explain="admin.role-delete-save" action="Delete role" confirm submit={(_, reason) => staffApi.deleteRole(deleting.code, reason)}
        onSuccess={() => { const name = deleting.name; setDeleting(undefined); done(`Deleted ${name}.`); }} />
    </Drawer>}
    {members && <RoleUsers role={members} onClose={() => setMembers(undefined)} onChange={() => list.reload()} />}
  </StaffCard>;
}

function RoleEditor({ role, readOnly, onClose, onSaved, onStale }: {
  role?: RoleSummary; readOnly?: boolean; onClose: () => void; onStale: () => void; onSaved: (role: RoleSummary, created: boolean) => void;
}) {
  const locked = !!role?.is_system || !!readOnly;
  const [grid, setGrid] = useState<RolePermission[]>(() => permissionGrid(role?.permissions));
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  function toggle(index: number, key: (typeof permissionActions)[number]["key"], value: boolean) {
    setGrid((rows) => rows.map((row, at) => at === index ? { ...row, [key]: value } : row));
  }

  return <Drawer title={role ? (locked ? role.name : `Edit ${role.name}`) : "Add role"} onClose={onClose}>
    {locked && <p className={roles.builtIn}><AdminIcon name="lock" size={14} />
      {role?.is_system ? "Built-in role. It can be viewed but not changed." : "Only built-in administrators can change roles."}</p>}
    <form className={css.form} onSubmit={async (event) => {
      event.preventDefault();
      if (locked || pending) return;
      const data = new FormData(event.currentTarget);
      const name = formText(data, "name");
      const description = formText(data, "description");
      const reason = formText(data, "reason");
      if (!name) { setFailure("Enter a role name."); return; }
      if (!reason) { setFailure("Enter a reason."); return; }
      setPending(true);
      setFailure("");
      try {
        const saved = await staffApi.saveRole({
          name, description: description || (role ? null : undefined), permissions: grantedPermissions(grid), reason,
          ...(role && { expected: { name: role.name, description: role.description ?? null, permissions: grantedPermissions(permissionGrid(role.permissions)) } }),
        }, role?.code);
        onSaved(saved, !role);
      } catch (error) {
        if (error instanceof ApiError && error.code === "stale_edit") onStale();
        setFailure(staffError(error));
      } finally {
        setPending(false);
      }
    }}>
      <fieldset className={css.fields} disabled={locked || pending}>
        <Input label="Name" explain="admin.role-name" name="name" defaultValue={role?.name} maxLength={60} required />
        <Textarea label="Description" explain="admin.role-description" name="description" defaultValue={role?.description} maxLength={300} />
        <fieldset className={roles.grid} data-explain="admin.role-grid">
          <legend>Permissions</legend>
          {!locked && <div className={css.buttons}>
            <button type="button" className={small} data-explain="admin.role-enable-all" onClick={() => setGrid(setAllPermissions(true))}>Enable all</button>
            <button type="button" className={small} data-explain="admin.role-clear-all" onClick={() => setGrid(setAllPermissions(false))}>Clear all</button>
          </div>}
          <table className={roles.table}>
            <caption className={surface.srOnly}>Permissions by area</caption>
            <thead><tr><th scope="col">Area</th>{permissionActions.map((action) => <th key={action.key} scope="col" data-explain={`admin.role-action.${action.key.replace("can_", "")}`}>{action.label}</th>)}</tr></thead>
            <tbody>{grid.map((row, index) => {
              const area = roleModules[index].label;
              return <tr key={row.module}>
                <th scope="row" data-explain={`admin.role-area.${row.module}`}>{area}</th>
                {permissionActions.map((action) => <td key={action.key} data-explain={`admin.perm.${row.module}.${action.key.replace("can_", "")}`}>
                  <input type="checkbox" className={roles.toggle} checked={row[action.key]}
                    aria-label={`${area}: ${action.label}`} onChange={(event) => toggle(index, action.key, event.target.checked)} />
                </td>)}
              </tr>;
            })}</tbody>
          </table>
        </fieldset>
        {!locked && <Textarea label="Reason" name="reason" required maxLength={2000} />}
      </fieldset>
      {failure && <p className={surface.error} role="alert">{failure}</p>}
      <div className={css.buttons}>
        {locked ? <button type="button" className={secondary} data-explain="admin.role-close" onClick={onClose}>Close</button> : <>
          <button type="button" className={secondary} data-explain="admin.role-discard" disabled={pending} onClick={onClose}>Discard</button>
          <button className={primary} data-explain="admin.role-save" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        </>}
      </div>
    </form>
  </Drawer>;
}

function RoleUsers({ role, onClose, onChange }: { role: RoleSummary; onClose: () => void; onChange: () => void }) {
  const [page, setPage] = useState(1);
  const [removing, setRemoving] = useState<StaffUser>();
  const [notice, setNotice] = useState("");
  const list = useLoad(`${role.code}:${page}`, (signal) => staffApi.roleUsers(role.code, page, signal));
  const isAdmin = !!usePermissions()?.is_admin;
  const removable = role.code !== "student" && isAdmin;
  return <Drawer title={`Users with ${role.name}`} onClose={onClose}>
    {!removable && <p className={surface.muted}>Every account keeps the student role, so it cannot be removed here.</p>}
    {notice && <p className={surface.note} role="status">{notice}</p>}
    <LoadFeedback {...list} />
    {list.data && <>
      {list.data.items.length ? <ul className={roles.members} data-explain="admin.role-members" aria-label={`Users with ${role.name}`}>
        {list.data.items.map((row) => <li key={row.id}>
          <div className={roles.member}>
            <strong>{row.display_name || "Profile incomplete"}</strong>
            <span className={surface.muted}>{row.email}</span>
          </div>
          <Status value={row.is_suspended ? "suspended" : "active"} />
          <button type="button" className={small} data-explain="admin.role-member-remove" disabled={!removable}
            aria-label={`Remove ${role.name} from ${row.display_name || row.email}`} onClick={() => setRemoving(row)}>Remove</button>
        </li>)}
      </ul> : <Empty><p>No users hold this role.</p></Empty>}
      <Pagination value={list.data.pagination} onPage={setPage} />
    </>}
    {removing && <section className={css.panel} data-explain="admin.role-revoke" aria-label="Remove role">
      <h3>Remove {role.name} from {removing.display_name || removing.email}</h3>
      <MutationForm key={removing.id} explain="admin.role-revoke-save" action="Remove role" confirm
        submit={(_, reason) => staffApi.revokeRole(removing.id, role.code, reason)}
        onSuccess={() => {
          setNotice(`Removed ${role.name} from ${removing.display_name || removing.email}.`);
          setRemoving(undefined); list.reload(); onChange();
        }} />
      <button type="button" className={secondary} onClick={() => setRemoving(undefined)}>Cancel</button>
    </section>}
  </Drawer>;
}
