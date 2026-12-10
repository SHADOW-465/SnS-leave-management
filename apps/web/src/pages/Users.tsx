import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, ErrorState, Select, Skeleton } from '@sns/ui';
import { api, type Me } from '../api.js';
import { canEditRoleSet, roleChoiceLocked } from '../role-choices.js';
import { departmentLabel, formatRelativeTime } from '../format.js';
import { Dialog } from '../Dialog.js';
import { useToast } from '../toast.js';
import { TempPasswordDialog } from './TempPasswordDialog.js';

type User = {
  id: string;
  /** Null when the person has no real email (an internal stand-in is never shown). */
  email: string | null;
  username: string | null;
  employeeId: string | null;
  employeeCode: string | null;
  firstName: string | null;
  lastName: string | null;
  name: string | null;
  status: string | null;
  employeeVersion: number | null;
  departmentName: string | null;
  teamName: string | null;
  isDisabled: boolean;
  lastLoginAt: string | null;
  activeSessions: number;
  workstationIp: string | null;
  workstationSeenAt: string | null;
  roles: string[];
};
type Org = {
  locations: { id: string; name: string }[];
  departments: { id: string; name: string }[];
  jobTitles: { id: string; name: string }[];
  employmentTypes: { id: string; name: string }[];
};
type Data = {
  users: User[];
  nextEmployeeCode: string;
  roles: { code: string; name: string; description: string }[];
  withoutAccount: {
    employeeId: string;
    code: string | null;
    name: string;
    email: string | null;
    departmentName: string;
  }[];
};
/** Shown once, straight after a login is created or a password is reset. */
type Issued = { name: string; login: string; employeeCode: string | null; password: string };

type NewAccount = {
  firstName: string;
  lastName: string;
  workEmail: string;
  username: string;
  employeeCode: string;
  departmentId: string;
  jobTitleId: string;
  employmentTypeId: string;
  locationId: string;
  joinedOn: string;
  hireBackground: 'fresher' | 'experienced';
  roles: string[];
};
type EditDraft = {
  id: string;
  employeeId: string | null;
  firstName: string;
  lastName: string;
  email: string;
  originalEmail: string;
  username: string;
  employeeCode: string;
  employeeVersion: number | null;
  roles: string[];
  originalRoles: string[];
};

function todayLocal(): string {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

export function UsersPage({ me }: { me: Me }) {
  const actorIsAdmin = me.roles.includes('admin');
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api<Data>('/api/v1/admin/users'),
  });
  const org = useQuery({
    queryKey: ['org'],
    queryFn: () => api<Org>('/api/v1/org'),
  });
  const toast = useToast();
  const setFlash = (f: { ok: boolean; text: string } | null) => {
    if (f) toast(f.text, f.ok);
  };
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState<EditDraft | null>(null);
  const [adding, setAdding] = useState<NewAccount | null>(null);
  const [removing, setRemoving] = useState<{
    user: User;
    reason: string;
    error?: string | null;
  } | null>(null);
  const [creating, setCreating] = useState<{
    employeeId: string;
    email: string;
    roles: string[];
  } | null>(null);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [pwFor, setPwFor] = useState<{
    name: string;
    accountId?: string;
    employeeId?: string;
    login: string;
    employeeCode: string | null;
  } | null>(null);

  function startAdd() {
    const directory = org.data;
    setEditing(null);
    setAdding({
      firstName: '',
      lastName: '',
      workEmail: '',
      username: '',
      employeeCode: q.data?.nextEmployeeCode ?? '',
      departmentId: directory?.departments[0]?.id ?? '',
      jobTitleId: directory?.jobTitles[0]?.id ?? '',
      employmentTypeId: directory?.employmentTypes[0]?.id ?? '',
      locationId: directory?.locations[0]?.id ?? '',
      joinedOn: todayLocal(),
      hireBackground: 'experienced',
      roles: ['employee'],
    });
  }

  async function addAccount() {
    if (!adding) return;
    try {
      const r = await api<{ temporaryPassword: string | null }>('/api/v1/employees', {
        method: 'POST',
        body: JSON.stringify({
          employeeCode: adding.employeeCode.trim(),
          firstName: adding.firstName.trim(),
          lastName: adding.lastName.trim(),
          workEmail: adding.workEmail.trim() || undefined,
          username: adding.username.trim() || undefined,
          joinedOn: adding.joinedOn,
          locationId: adding.locationId,
          departmentId: adding.departmentId,
          jobTitleId: adding.jobTitleId,
          employmentTypeId: adding.employmentTypeId,
          createAccount: true,
          hireBackground: adding.hireBackground,
          roles: adding.roles,
        }),
      });
      if (r.temporaryPassword) {
        setIssued({
          name: `${adding.firstName.trim()} ${adding.lastName.trim()}`,
          login: adding.username.trim() || adding.employeeCode.trim(),
          employeeCode: adding.employeeCode.trim(),
          password: r.temporaryPassword,
        });
      }
      setFlash({
        ok: true,
        text: `${adding.firstName.trim()} ${adding.lastName.trim()} can sign in. Give them the temporary password.`,
      });
      setAdding(null);
      await qc.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (e) {
      setFlash({ ok: false, text: e instanceof Error ? e.message : 'Could not add the account.' });
    }
  }

  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  async function saveEdit() {
    if (!editing) return;
    const emailChanged = editing.email.trim() !== editing.originalEmail;
    if (!editing.roles.length) {
      setEditError('Choose at least one role for this person.');
      return;
    }
    if (editing.employeeId && (!editing.firstName.trim() || !editing.lastName.trim())) {
      setEditError('First and last name cannot be empty.');
      return;
    }
    if (emailChanged && editing.email.trim() && !editing.email.includes('@')) {
      setEditError('That does not look like an email address. Leave it empty if they have none.');
      return;
    }
    setSaving(true);
    setEditError(null);
    try {
      const patch = await api<{ version?: number; message?: string }>(
        `/api/v1/admin/users/${editing.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            firstName: editing.firstName.trim() || undefined,
            lastName: editing.lastName.trim() || undefined,
            // Left out when unchanged or blank, so a stand-in email is never overwritten.
            email: emailChanged && editing.email.trim() ? editing.email.trim() : undefined,
            username: editing.username.trim() || undefined,
            employeeCode: editing.employeeCode.trim() || undefined,
            ...(editing.employeeVersion != null
              ? { expectedVersion: editing.employeeVersion }
              : {}),
          }),
        },
      );
      const rolesChanged =
        editing.roles.length !== editing.originalRoles.length ||
        editing.roles.some((r) => !editing.originalRoles.includes(r));
      const mayEditRoles = canEditRoleSet(actorIsAdmin, editing.originalRoles);
      if (rolesChanged && mayEditRoles) {
        await api(`/api/v1/admin/users/${editing.id}/roles`, {
          method: 'PUT',
          body: JSON.stringify({ roles: editing.roles }),
        });
      }
      const e = editing;
      // Update the row where it stands, so the list does not jump; refresh quietly after.
      qc.setQueryData<Data>(['admin-users'], (d) =>
        d
          ? {
              ...d,
              users: d.users.map((u) =>
                u.id === e.id
                  ? {
                      ...u,
                      firstName: e.firstName.trim() || u.firstName,
                      lastName: e.lastName.trim() || u.lastName,
                      name: u.employeeId
                        ? `${e.firstName.trim() || u.firstName} ${e.lastName.trim() || u.lastName}`
                        : u.name,
                      email: emailChanged && e.email.trim() ? e.email.trim() : u.email,
                      username: e.username.trim() || u.username,
                      employeeCode: e.employeeCode.trim() || u.employeeCode,
                      employeeVersion: patch.version ?? u.employeeVersion,
                      roles: rolesChanged && mayEditRoles ? e.roles : u.roles,
                    }
                  : u,
              ),
            }
          : d,
      );
      toast(patch.message ?? 'Account updated.');
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save.';
      setEditError(msg);
      toast(msg, false);
    } finally {
      setSaving(false);
    }
  }

  async function removeAccount() {
    if (!removing) return;
    const u = removing.user;
    if (u.status !== 'exited' && removing.reason.trim().length < 3) {
      setRemoving({ ...removing, error: 'Type a short reason, for example "Resigned".' });
      return;
    }
    try {
      if (u.employeeId && u.employeeVersion != null && u.status !== 'exited') {
        await api(`/api/v1/employees/${u.employeeId}/deactivate`, {
          method: 'POST',
          body: JSON.stringify({
            reason: removing.reason.trim(),
            exitedOn: todayLocal(),
            expectedVersion: u.employeeVersion,
          }),
        });
        setFlash({
          ok: true,
          text: `${u.name ?? u.email ?? 'this person'} is marked as left and cannot sign in. Their leave history is kept.`,
        });
      } else if (u.status === 'exited' && u.employeeId && u.employeeVersion != null) {
        await api(`/api/v1/employees/${u.employeeId}/reactivate`, {
          method: 'POST',
          body: JSON.stringify({ expectedVersion: u.employeeVersion }),
        });
        setFlash({ ok: true, text: `${u.name ?? u.email ?? 'this person'} can sign in again.` });
      } else {
        await api(`/api/v1/admin/users/${u.id}/disabled`, {
          method: 'PUT',
          body: JSON.stringify({ disabled: !u.isDisabled }),
        });
        setFlash({
          ok: true,
          text: u.isDisabled ? 'Account enabled.' : 'Account disabled and signed out.',
        });
      }
      setRemoving(null);
      await qc.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (e) {
      setFlash({
        ok: false,
        text: e instanceof Error ? e.message : 'Could not update the account.',
      });
    }
  }

  async function createLogin() {
    if (!creating) return;
    try {
      const r = await api<{
        email: string;
        employeeCode: string;
        temporaryPassword: string;
        message: string;
      }>('/api/v1/admin/users', {
        method: 'POST',
        body: JSON.stringify({ ...creating, email: creating.email.trim() || undefined }),
      });
      const person = q.data?.withoutAccount.find((w) => w.employeeId === creating.employeeId);
      setIssued({
        name: person?.name ?? r.email,
        login: r.email,
        employeeCode: r.employeeCode,
        password: r.temporaryPassword,
      });
      setFlash({ ok: true, text: r.message });
      setCreating(null);
      await qc.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (e) {
      setFlash({ ok: false, text: e instanceof Error ? e.message : 'Could not create the login.' });
    }
  }

  function resetPassword(u: User) {
    setPwFor({
      name: u.name ?? u.email ?? 'this person',
      accountId: u.id,
      login: u.username ?? u.email ?? '',
      employeeCode: u.employeeCode,
    });
  }

  async function run(
    path: string,
    method: string,
    body: unknown,
    ok: string,
    confirmText?: string,
  ) {
    if (confirmText && !window.confirm(confirmText)) return;
    try {
      await api(path, { method, body: JSON.stringify(body) });
      setFlash({ ok: true, text: ok });
      setEditing(null);
      await qc.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (e) {
      setFlash({ ok: false, text: e instanceof Error ? e.message : 'Could not save.' });
    }
  }

  if (q.isLoading) return <Skeleton rows={8} />;
  if (q.isError || !q.data)
    return (
      <ErrorState
        title="Could not load users"
        body={q.error instanceof Error ? q.error.message : 'Try again in a moment.'}
        onRetry={() => void q.refetch()}
      />
    );
  const { users, roles, withoutAccount } = q.data;
  const needle = filter.toLowerCase();
  const shown = users.filter((u) =>
    `${u.name ?? ''} ${u.email ?? ''} ${u.username ?? ''} ${u.employeeCode ?? ''} ${u.roles.join(' ')} ${u.departmentName ?? ''}`
      .toLowerCase()
      .includes(needle),
  );

  return (
    <div className="users">
      <div className="title-row">
        <p className="page-bar-desc">
          Add an employee and their sign-in, edit the account, or remove it. Removing marks them as
          left and turns the sign-in off. Leave history is kept. Only HR and administrators can do
          this. People sign in with username, work email, or employee ID. New accounts get their own
          random temporary password, shown once, and the person must change it at first sign-in.
          Passwords are never shown on this list.
        </p>
        {adding ? null : (
          <Button variant="primary" onClick={startAdd}>
            Add account
          </Button>
        )}
      </div>
      {pwFor ? (
        <TempPasswordDialog
          name={pwFor.name}
          accountId={pwFor.accountId ?? null}
          employeeId={pwFor.employeeId ?? null}
          onClose={() => setPwFor(null)}
          onDone={(r) => {
            setIssued({
              name: pwFor.name,
              login: r.username ?? pwFor.login,
              employeeCode: pwFor.employeeCode,
              password: r.password,
            });
            setPwFor(null);
            void qc.invalidateQueries({ queryKey: ['admin-users'] });
          }}
        />
      ) : null}
      {issued ? (
        <section className="card issued" role="status">
          <h2>Give these details to {issued.name}</h2>
          <dl>
            <dt>Sign in with</dt>
            <dd className="mono">
              {issued.login}
              {issued.employeeCode ? ` or ${issued.employeeCode}` : ''}
            </dd>
            <dt>First password</dt>
            <dd className="mono">{issued.password}</dd>
          </dl>
          <p className="muted small">
            They change this from Profile → Change password. Chosen passwords are never shown here.
          </p>
          <div className="actions">
            <Button
              size="sm"
              onClick={() =>
                void navigator.clipboard?.writeText(
                  `Sign in: ${issued.login}${issued.employeeCode ? ` (or ${issued.employeeCode})` : ''}\nTemporary password: ${issued.password}`,
                )
              }
            >
              Copy
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setIssued(null)}>
              Done
            </Button>
          </div>
        </section>
      ) : null}

      {adding ? (
        <section className="card">
          <h2>Add account</h2>
          <p className="muted small">
            This creates the employee and a sign-in. A random temporary password is generated for
            them and shown once. They must change it at first sign-in.
          </p>
          {org.isError ? (
            <p className="bad-text">Could not load departments. Reload and try again.</p>
          ) : (
            <div className="create">
              <div className="grid">
                <label className="small">
                  First name
                  <input
                    className="input"
                    value={adding.firstName}
                    onChange={(e) => setAdding({ ...adding, firstName: e.target.value })}
                  />
                </label>
                <label className="small">
                  Last name
                  <input
                    className="input"
                    value={adding.lastName}
                    onChange={(e) => setAdding({ ...adding, lastName: e.target.value })}
                  />
                </label>
                <label className="small">
                  Work email (optional)
                  <input
                    className="input"
                    type="email"
                    placeholder="Leave empty if they have none"
                    value={adding.workEmail}
                    onChange={(e) => setAdding({ ...adding, workEmail: e.target.value })}
                  />
                </label>
                <label className="small">
                  Username
                  <input
                    className="input"
                    autoComplete="off"
                    placeholder="e.g. vijay.anand"
                    value={adding.username}
                    onChange={(e) => setAdding({ ...adding, username: e.target.value })}
                  />
                </label>
                <label className="small">
                  Employee ID (next one is filled in)
                  <input
                    className="input"
                    value={adding.employeeCode}
                    onChange={(e) => setAdding({ ...adding, employeeCode: e.target.value })}
                  />
                </label>
                <label className="small">
                  Department
                  <Select
                    fullWidth
                    aria-label="Department"
                    value={adding.departmentId}
                    options={(org.data?.departments ?? []).map((d) => ({
                      value: d.id,
                      label: d.name,
                    }))}
                    onChange={(departmentId) => setAdding({ ...adding, departmentId })}
                  />
                </label>
                <label className="small">
                  Job title
                  <Select
                    fullWidth
                    aria-label="Job title"
                    value={adding.jobTitleId}
                    options={(org.data?.jobTitles ?? []).map((d) => ({
                      value: d.id,
                      label: d.name,
                    }))}
                    onChange={(jobTitleId) => setAdding({ ...adding, jobTitleId })}
                  />
                </label>
                <label className="small">
                  Employment type
                  <Select
                    fullWidth
                    aria-label="Employment type"
                    value={adding.employmentTypeId}
                    options={(org.data?.employmentTypes ?? []).map((d) => ({
                      value: d.id,
                      label: d.name,
                    }))}
                    onChange={(employmentTypeId) => setAdding({ ...adding, employmentTypeId })}
                  />
                </label>
                <label className="small">
                  Location
                  <Select
                    fullWidth
                    aria-label="Location"
                    value={adding.locationId}
                    options={(org.data?.locations ?? []).map((d) => ({
                      value: d.id,
                      label: d.name,
                    }))}
                    onChange={(locationId) => setAdding({ ...adding, locationId })}
                  />
                </label>
                <label className="small">
                  Hired as
                  <Select
                    fullWidth
                    aria-label="Hired as"
                    value={adding.hireBackground}
                    options={[
                      { value: 'experienced', label: 'Experienced (1 day a month on probation)' },
                      { value: 'fresher', label: 'Fresher (no leave on probation)' },
                    ]}
                    onChange={(hireBackground) =>
                      setAdding({
                        ...adding,
                        hireBackground: hireBackground === 'fresher' ? 'fresher' : 'experienced',
                      })
                    }
                  />
                </label>
                <label className="small">
                  Joined on
                  <input
                    className="input"
                    type="date"
                    value={adding.joinedOn}
                    onChange={(e) => setAdding({ ...adding, joinedOn: e.target.value })}
                  />
                </label>
              </div>
              <div className="roles">
                {roles.map((r) => (
                  <label key={r.code}>
                    <input
                      type="checkbox"
                      disabled={roleChoiceLocked(actorIsAdmin, r.code)}
                      checked={adding.roles.includes(r.code)}
                      onChange={(e) =>
                        setAdding({
                          ...adding,
                          roles: e.target.checked
                            ? [...adding.roles, r.code]
                            : adding.roles.filter((x) => x !== r.code),
                        })
                      }
                    />
                    <span>
                      <strong>{r.name}</strong>
                      <span className="muted small"> — {r.description}</span>
                    </span>
                  </label>
                ))}
              </div>
              <div className="actions">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    const missing = [
                      !adding.firstName.trim() && 'first name',
                      !adding.lastName.trim() && 'last name',
                      adding.employeeCode.trim().length < 2 && 'employee ID',
                      !adding.departmentId && 'department',
                      !adding.jobTitleId && 'job title',
                      !adding.employmentTypeId && 'employment type',
                      !adding.locationId && 'location',
                      !adding.roles.length && 'at least one role',
                    ].filter(Boolean);
                    if (missing.length) {
                      toast(`Please fill in: ${missing.join(', ')}.`, false);
                      return;
                    }
                    if (adding.workEmail.trim() && !adding.workEmail.includes('@')) {
                      toast(
                        'That does not look like an email address. Leave it empty if they have none.',
                        false,
                      );
                      return;
                    }
                    void addAccount();
                  }}
                >
                  Create account
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAdding(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </section>
      ) : null}

      {editing ? (
        <Dialog
          title={`Edit ${editing.firstName || editing.originalEmail || 'account'}`}
          onClose={() => {
            setEditing(null);
            setEditError(null);
          }}
          width={560}
          footer={
            <>
              <Button
                onClick={() => {
                  setEditing(null);
                  setEditError(null);
                }}
              >
                Cancel
              </Button>
              <Button variant="primary" aria-busy={saving} onClick={() => void saveEdit()}>
                {saving ? 'Saving…' : 'Save'}
              </Button>
            </>
          }
        >
          <div className="create editform">
            {editing.employeeId ? (
              <div className="grid">
                <label className="small">
                  First name
                  <input
                    className="input"
                    value={editing.firstName}
                    onChange={(e) => setEditing({ ...editing, firstName: e.target.value })}
                  />
                </label>
                <label className="small">
                  Last name
                  <input
                    className="input"
                    value={editing.lastName}
                    onChange={(e) => setEditing({ ...editing, lastName: e.target.value })}
                  />
                </label>
                <label className="small">
                  Work email
                  <input
                    className="input"
                    type="email"
                    placeholder="Email not set"
                    value={editing.email}
                    onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                  />
                </label>
                <label className="small">
                  Username
                  <input
                    className="input"
                    autoComplete="off"
                    value={editing.username}
                    onChange={(e) => setEditing({ ...editing, username: e.target.value })}
                  />
                </label>
                <label className="small">
                  Employee ID
                  <input
                    className="input"
                    placeholder="Not assigned yet"
                    value={editing.employeeCode}
                    onChange={(e) => setEditing({ ...editing, employeeCode: e.target.value })}
                  />
                </label>
              </div>
            ) : (
              <label className="small">
                Sign-in email
                <input
                  className="input"
                  type="email"
                  value={editing.email}
                  onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                />
              </label>
            )}
            {canEditRoleSet(actorIsAdmin, editing.originalRoles) ? (
              <div className="roles">
                {roles.map((r) => (
                  <label key={r.code}>
                    <input
                      type="checkbox"
                      disabled={roleChoiceLocked(actorIsAdmin, r.code)}
                      checked={editing.roles.includes(r.code)}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          roles: e.target.checked
                            ? [...editing.roles, r.code]
                            : editing.roles.filter((x) => x !== r.code),
                        })
                      }
                    />
                    <span>
                      <strong>{r.name}</strong>
                      <span className="muted small"> — {r.description}</span>
                    </span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="muted small">
                Only an administrator can change an administrator’s roles.
              </p>
            )}
            {editError ? (
              <div className="form-error" role="alert">
                {editError}
              </div>
            ) : null}
          </div>
        </Dialog>
      ) : null}

      {removing ? (
        <Dialog
          title={`${removing.user.status === 'exited' ? 'Restore' : 'Remove'} ${removing.user.name ?? removing.user.email ?? 'account'}`}
          onClose={() => setRemoving(null)}
          footer={
            <>
              <Button onClick={() => setRemoving(null)}>Cancel</Button>
              <Button variant="primary" onClick={() => void removeAccount()}>
                {removing.user.status === 'exited' ? 'Restore access' : 'Mark as left'}
              </Button>
            </>
          }
        >
          {removing.user.status === 'exited' ? (
            <p style={{ margin: 0 }}>They can sign in again. Their old leave history stays.</p>
          ) : (
            <>
              <p style={{ margin: '0 0 10px' }}>
                They will be marked as left, signed out everywhere, and cannot sign in. Nothing is
                deleted: their record and leave history stay, and you can <strong>Restore</strong>{' '}
                them later from this list.
              </p>
              <label className="small" style={{ display: 'block' }}>
                Reason
                <input
                  className="input"
                  data-autofocus
                  value={removing.reason}
                  onChange={(e) =>
                    setRemoving({ ...removing, reason: e.target.value, error: null })
                  }
                />
              </label>
              {removing.error ? (
                <div className="form-error" role="alert" style={{ marginTop: 8 }}>
                  {removing.error}
                </div>
              ) : null}
            </>
          )}
        </Dialog>
      ) : null}

      {withoutAccount.length ? (
        <section className="card">
          <h2>People without a sign-in ({withoutAccount.length})</h2>
          <p className="muted small">
            They cannot apply for leave or approve anything until they have one.
          </p>
          <table>
            <tbody>
              {withoutAccount.map((w) => (
                <tr key={w.employeeId}>
                  <td>
                    <strong>{w.name}</strong>
                    <div className="muted small">
                      {w.code ?? 'ID not assigned'} · {departmentLabel(w.departmentName)}
                    </div>
                  </td>
                  <td>
                    {creating?.employeeId === w.employeeId ? (
                      <div className="create">
                        <label className="small">
                          Sign-in email (optional)
                          <input
                            className="input"
                            type="email"
                            placeholder="Email not set"
                            value={creating.email}
                            onChange={(e) => setCreating({ ...creating, email: e.target.value })}
                          />
                        </label>
                        <div className="roles">
                          {roles.map((r) => (
                            <label key={r.code}>
                              <input
                                type="checkbox"
                                disabled={roleChoiceLocked(actorIsAdmin, r.code)}
                                checked={creating.roles.includes(r.code)}
                                onChange={(e) =>
                                  setCreating({
                                    ...creating,
                                    roles: e.target.checked
                                      ? [...creating.roles, r.code]
                                      : creating.roles.filter((x) => x !== r.code),
                                  })
                                }
                              />
                              <span>
                                <strong>{r.name}</strong>
                                <span className="muted small"> — {r.description}</span>
                              </span>
                            </label>
                          ))}
                        </div>
                        <div className="actions">
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => {
                              if (!creating.roles.length) {
                                toast('Choose at least one role first.', false);
                                return;
                              }
                              if (creating.email.trim() && !creating.email.includes('@')) {
                                toast('That does not look like an email address.', false);
                                return;
                              }
                              void createLogin();
                            }}
                          >
                            Create sign-in
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setCreating(null)}>
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() =>
                          setCreating({
                            employeeId: w.employeeId,
                            email: w.email ?? '',
                            roles: ['employee'],
                          })
                        }
                      >
                        Create sign-in
                      </Button>
                    )}
                    {creating?.employeeId === w.employeeId ? null : (
                      <Button
                        size="sm"
                        onClick={() =>
                          setPwFor({
                            name: w.name,
                            employeeId: w.employeeId,
                            login: (w.code ?? '').toLowerCase(),
                            employeeCode: w.code,
                          })
                        }
                      >
                        Set temporary password
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      <section className="card">
        <input
          className="input"
          placeholder="Search by name, email, employee ID or role"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <table>
          <thead>
            <tr>
              <th>Person</th>
              <th>Roles</th>
              <th>Access</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={4} className="muted">
                  No accounts match that search.
                </td>
              </tr>
            ) : null}
            {shown.map((u) => {
              const self = u.id === me.id;
              const left = u.status === 'exited';
              return (
                <tr key={u.id} className={u.isDisabled ? 'off' : ''}>
                  <td>
                    <strong>{u.name ?? u.email ?? 'Account'}</strong>
                    {self ? <span className="muted small"> (you)</span> : null}
                    <div className="muted small">
                      {[u.username, u.email ?? 'Email not set', u.employeeCode ?? 'ID not assigned']
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    {u.employeeId ? (
                      <div className="muted small">
                        {[
                          departmentLabel(u.departmentName),
                          u.teamName ? `Team: ${u.teamName}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <div className="chips">
                      {u.roles.map((r) => (
                        <span key={r} className="chip">
                          {roles.find((x) => x.code === r)?.name ?? r}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="small">
                    {left ? (
                      <strong>Left</strong>
                    ) : u.isDisabled ? (
                      <strong className="bad-text">Disabled</strong>
                    ) : (
                      <span>Active</span>
                    )}
                    <div className="muted">
                      {u.lastLoginAt
                        ? `Last signed in ${formatRelativeTime(u.lastLoginAt)}`
                        : 'Never signed in'}
                      {u.activeSessions
                        ? ` · ${u.activeSessions} open session${u.activeSessions > 1 ? 's' : ''}`
                        : ''}
                    </div>
                    {u.workstationIp ? (
                      <div className="muted">Bound to workstation {u.workstationIp}</div>
                    ) : null}
                  </td>
                  <td>
                    <div className="actions">
                      <Button
                        size="sm"
                        onClick={() => {
                          setAdding(null);
                          setRemoving(null);
                          setEditing({
                            id: u.id,
                            employeeId: u.employeeId,
                            firstName: u.firstName ?? '',
                            lastName: u.lastName ?? '',
                            email: u.email ?? '',
                            originalEmail: u.email ?? '',
                            username: u.username ?? '',
                            employeeCode: u.employeeCode ?? '',
                            employeeVersion: u.employeeVersion,
                            roles: [...u.roles],
                            originalRoles: [...u.roles],
                          });
                        }}
                      >
                        Edit
                      </Button>
                      {!self ? (
                        <Button
                          size="sm"
                          onClick={() => {
                            setAdding(null);
                            setEditing(null);
                            setRemoving({ user: u, reason: '' });
                          }}
                        >
                          {left ? 'Restore' : 'Remove'}
                        </Button>
                      ) : null}
                      {!self && !left ? (
                        <Button
                          size="sm"
                          onClick={() =>
                            void run(
                              `/api/v1/admin/users/${u.id}/disabled`,
                              'PUT',
                              { disabled: !u.isDisabled },
                              u.isDisabled
                                ? 'Account enabled.'
                                : 'Account disabled and signed out.',
                              u.isDisabled
                                ? undefined
                                : `Disable ${u.name ?? u.email ?? 'this person'}? They will be signed out and cannot sign in until re-enabled. Their record stays.`,
                            )
                          }
                        >
                          {u.isDisabled ? 'Enable' : 'Disable'}
                        </Button>
                      ) : null}
                      {u.activeSessions ? (
                        <Button
                          size="sm"
                          onClick={() =>
                            void run(
                              `/api/v1/admin/users/${u.id}/sign-out-everywhere`,
                              'POST',
                              {},
                              'Signed out of other sessions.',
                            )
                          }
                        >
                          Sign out everywhere
                        </Button>
                      ) : null}
                      {!self && (actorIsAdmin || !u.roles.includes('admin')) ? (
                        <Button size="sm" onClick={() => resetPassword(u)}>
                          Reset password
                        </Button>
                      ) : null}
                      {u.workstationIp ? (
                        <Button
                          size="sm"
                          onClick={() =>
                            void run(
                              `/api/v1/admin/users/${u.id}/release-workstation`,
                              'POST',
                              {},
                              'Workstation released. They can sign in from a new computer.',
                            )
                          }
                        >
                          Release workstation
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <style>{`
        .users { display:flex; flex-direction:column; gap:16px; }
        .users h1 { margin:0 0 4px; font-size:22px; }
        .users .title-row { display:flex; justify-content:space-between; gap:16px; align-items:flex-start; flex-wrap:wrap; }
        .users .grid { display:grid; grid-template-columns:1fr 1fr; gap:8px 12px; }
        @media (max-width: 640px) { .users .grid { grid-template-columns:1fr; } }
        .users .muted { color:var(--text-secondary); }
        .users .small { font-size:12.5px; }
        .users h2 { margin:0 0 6px; font-size:15px; }
        .users .issued { border-color:#abefc6; background:#f6fef9; }
        .users .issued dl { display:grid; grid-template-columns:auto 1fr; gap:4px 12px; margin:8px 0; font-size:13.5px; }
        .users .issued dt { color:var(--text-secondary); }
        .users .issued dd { margin:0; font-weight:600; }
        .users .create { display:flex; flex-direction:column; gap:8px; max-width:460px; }
        .users .create label.small { display:flex; flex-direction:column; gap:4px; }
        .users .card { background:#fff; border:1px solid var(--border-subtle); border-radius:12px; padding:16px 18px; overflow-x:auto; }
        .users table { width:100%; border-collapse:collapse; margin-top:10px; }
        .users th { text-align:left; font-size:12px; color:var(--text-tertiary); font-weight:600; padding:6px 8px; }
        .users td { padding:10px 8px; border-top:1px solid #f3f3ef; vertical-align:top; }
        .users tr.off td { opacity:.65; }
        .users .chips { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
        .users .chip { background:#f1f1ee; border-radius:999px; padding:2px 9px; font-size:12px; }
        .users .link { background:none; border:0; color:var(--accent,#4f46e5); cursor:pointer; font-size:12.5px; }
        .users .roles { display:flex; flex-direction:column; gap:6px; max-width:420px; }
        .users .roles label { display:flex; gap:8px; align-items:flex-start; font-size:13px; }
        .users .actions { display:flex; flex-wrap:wrap; gap:6px; }
        .users .bad-text { color:#b42318; }
        .modal-body .editform { display:flex; flex-direction:column; gap:8px; max-width:none; }
        .modal-body .editform .grid { display:grid; grid-template-columns:1fr 1fr; gap:8px 12px; }
        .modal-body .editform label.small { display:flex; flex-direction:column; gap:4px; font-size:12.5px; }
        .modal-body .editform .roles { display:flex; flex-direction:column; gap:6px; }
        .modal-body .editform .roles label { flex-direction:row; gap:8px; align-items:flex-start; font-size:13px; }
        .modal-body .form-error { color:#b42318; font-size:13px; }
        .users .flash { display:flex; justify-content:space-between; padding:10px 14px; border-radius:10px; font-size:13.5px; }
        .users .flash.ok { background:#ecfdf3; color:#05603a; }
        .users .flash.bad { background:#fef3f2; color:#b42318; }
        .users .flash button { background:none; border:0; cursor:pointer; font-size:16px; color:inherit; }
      `}</style>
    </div>
  );
}
