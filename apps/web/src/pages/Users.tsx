import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, EmptyState, ErrorState, Select, Skeleton } from '@sns/ui';
import { api, type Me } from '../api.js';
import {
  loginsCsv,
  matchesStatus,
  mergeAccessRows,
  STATUS_LABEL,
  type AccessRow,
  type AccessUser,
  type ExportRow,
  type LoginsEmployee,
  type StatusFilter,
} from '../access-rows.js';
import { AttentionDialog, type AttentionItem } from '../Attention.js';
import { canEditRoleSet, roleChoiceLocked } from '../role-choices.js';
import { departmentLabel, downloadBase64, formatRelativeTime, XLSX_MIME } from '../format.js';
import { Dialog } from '../Dialog.js';
import { useToast } from '../toast.js';
import { AssignDialog, DEFAULT_PASSWORD, PasswordField, passwordProblem } from './LoginDialogs.js';
import { TempPasswordDialog } from './TempPasswordDialog.js';

type UsersData = {
  users: AccessUser[];
  nextEmployeeCode: string;
  roles: { code: string; name: string; description: string }[];
};
type LoginsData = {
  employees: LoginsEmployee[];
  departments: { id: string; name: string }[];
  nonStandardCodeCount: number;
};
type Org = {
  locations: { id: string; name: string }[];
  departments: { id: string; name: string }[];
  jobTitles: { id: string; name: string }[];
  employmentTypes: { id: string; name: string }[];
};
type Bulk = {
  created: { employeeId: string; code: string; name: string; username: string }[];
  skipped: { employeeId: string; name: string; reason: string }[];
  workbookBase64: string;
  filename: string;
};
/** What the last create or reset did. Passwords live only here, in memory, until closed. */
type Result = {
  kind: 'created' | 'reset';
  rows: ExportRow[];
  skipped: { name: string; reason: string }[];
  workbook: { base64: string; filename: string } | null;
  exported: boolean;
};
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
  row: AccessRow;
  loading: boolean;
  firstName: string;
  lastName: string;
  email: string;
  originalEmail: string;
  username: string;
  employeeCode: string;
  originalCode: string;
  version: number | null;
  roles: string[];
  originalRoles: string[];
};
type EmployeeDetail = {
  first_name: string;
  last_name: string;
  work_email: string;
  employee_code: string;
  version: number;
};

const NEW_STATUS = 'Must change password at first sign-in';
const STATUS_CHIPS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'none', label: 'No login' },
  { value: 'active', label: 'Active' },
  { value: 'disabled', label: 'Disabled or left' },
];
const ALL = 'all';

function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function downloadCsv(rows: ExportRow[], prefix: string) {
  const url = URL.createObjectURL(new Blob([loginsCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), {
    href: url,
    download: `${prefix}-${todayLocal().replaceAll('-', '')}.csv`,
  });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

export function UsersPage({ me }: { me: Me }) {
  const actorIsAdmin = me.roles.includes('admin');
  const qc = useQueryClient();
  const toast = useToast();
  const usersQ = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api<UsersData>('/api/v1/admin/users'),
  });
  const loginsQ = useQuery({
    queryKey: ['admin-logins'],
    queryFn: () => api<LoginsData>('/api/v1/admin/logins'),
  });
  const [search, setSearch] = useState('');
  const [statusF, setStatusF] = useState<StatusFilter>('all');
  const [dept, setDept] = useState(ALL);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [password, setPassword] = useState(DEFAULT_PASSWORD);
  const [showPw, setShowPw] = useState(false);
  const [problem, setProblem] = useState<ReactNode>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [confirmReset, setConfirmReset] = useState<AccessRow[] | null>(null);
  const [editing, setEditing] = useState<EditDraft | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState<NewAccount | null>(null);
  const [removing, setRemoving] = useState<{
    user: AccessUser;
    reason: string;
    error?: string | null;
  } | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [pwFor, setPwFor] = useState<AccessUser | null>(null);
  const [exporting, setExporting] = useState(false);
  const pwRef = useRef<HTMLInputElement>(null);
  const org = useQuery({
    queryKey: ['org'],
    queryFn: () => api<Org>('/api/v1/org'),
    enabled: adding !== null,
  });

  const rows = useMemo(
    () => mergeAccessRows(loginsQ.data?.employees ?? [], usersQ.data?.users ?? []),
    [loginsQ.data, usersQ.data],
  );
  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        matchesStatus(r, statusF) &&
        (dept === ALL || r.departmentId === dept) &&
        (!needle ||
          `${r.name} ${r.code ?? ''} ${r.username ?? ''} ${r.email ?? ''} ${r.departmentName ?? ''} ${r.roles.join(' ')}`
            .toLowerCase()
            .includes(needle)),
    );
  }, [rows, search, statusF, dept]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin-users'] });
    void qc.invalidateQueries({ queryKey: ['admin-logins'] });
  };
  const roleName = (code: string) => usersQ.data?.roles.find((r) => r.code === code)?.name ?? code;
  const rolesText = (r: AccessRow) => r.roles.map(roleName).join(', ') || 'Employee';
  const selectedRows = rows.filter((r) => selected.has(r.key));
  const readyForLogin = (r: AccessRow) =>
    r.status === 'none' && r.employeeId !== null && !r.codeNeedsAssigning;

  function toggle(key: string) {
    setProblem(null);
    setSelected((s) => {
      const n = new Set(s);
      if (!n.delete(key)) n.add(key);
      return n;
    });
  }
  function selectWithoutLogin() {
    const keys = rows.filter(readyForLogin).map((r) => r.key);
    setProblem(null);
    setSelected(new Set(keys));
    setStatusF('none');
    toast(
      keys.length
        ? `Selected ${plural(keys.length, 'person', 'people')} without a login.`
        : 'Everyone with an employee ID already has a login.',
      keys.length > 0,
    );
  }
  function checkPassword(): boolean {
    const bad = passwordProblem(password);
    if (!bad) return true;
    setProblem(
      <>
        {bad}{' '}
        <button type="button" className="linkish" onClick={() => pwRef.current?.focus()}>
          Fix the password
        </button>
      </>,
    );
    toast(bad, false);
    pwRef.current?.focus();
    return false;
  }
  function nothingSelected(what: string) {
    setProblem(
      <>
        Tick people in the table to {what}, or{' '}
        <button type="button" className="linkish" onClick={selectWithoutLogin}>
          select everyone without a login
        </button>
        .
      </>,
    );
    toast('Nobody is selected yet.', false);
  }

  async function createLogins(targets: AccessRow[]) {
    if (busy) return;
    if (targets.length === 0) return nothingSelected('create logins');
    const ready = targets.filter(readyForLogin);
    if (ready.length === 0) {
      const needId = targets.filter((r) => r.codeNeedsAssigning).length;
      setProblem(
        needId ? (
          <>
            {plural(needId, 'selected person needs', 'selected people need')} an employee ID first.{' '}
            <button type="button" className="linkish" onClick={() => setAssigning(true)}>
              Assign employee IDs
            </button>
          </>
        ) : (
          <>
            Everyone selected already has a login. Use <strong>Reset password</strong> instead, or{' '}
            <button type="button" className="linkish" onClick={selectWithoutLogin}>
              select people without a login
            </button>
            .
          </>
        ),
      );
      toast('Nobody selected can be given a new login.', false);
      return;
    }
    if (!checkPassword()) return;
    setProblem(null);
    setBusy(`Creating ${plural(ready.length, 'login')}…`);
    try {
      const r = await api<Bulk>('/api/v1/admin/logins/bulk', {
        method: 'POST',
        body: JSON.stringify({
          employeeIds: ready.map((x) => x.employeeId),
          temporaryPassword: password,
        }),
      });
      const notReady = targets
        .filter((t) => !readyForLogin(t))
        .map((t) => ({
          name: t.name,
          reason: t.codeNeedsAssigning ? 'Needs an employee ID first' : 'Already has a login',
        }));
      setResult({
        kind: 'created',
        rows: r.created.map((c) => ({
          username: c.username,
          code: c.code,
          name: c.name,
          role: 'Employee',
          password,
          status: NEW_STATUS,
        })),
        skipped: [...r.skipped, ...notReady],
        workbook: r.created.length ? { base64: r.workbookBase64, filename: r.filename } : null,
        exported: false,
      });
      setSelected(new Set());
      toast(
        `Created ${plural(r.created.length, 'login')}` +
          (r.skipped.length + notReady.length
            ? `, skipped ${r.skipped.length + notReady.length}.`
            : '.'),
        r.created.length > 0,
      );
      refresh();
    } catch (e) {
      const msg = `${errText(e, 'Could not create the logins.')} Nothing was created.`;
      setProblem(msg);
      toast(msg, false);
    } finally {
      setBusy(null);
    }
  }

  function askReset(targets: AccessRow[]) {
    if (busy) return;
    if (targets.length === 0) return nothingSelected('reset passwords');
    if (!targets.some((r) => r.user)) {
      setProblem(
        <>
          Nobody selected has a login yet. Use <strong>Create logins</strong> for them instead.
        </>,
      );
      toast('Nobody selected has a login to reset.', false);
      return;
    }
    if (!checkPassword()) return;
    setProblem(null);
    setConfirmReset(targets);
  }

  async function resetPasswords(targets: AccessRow[]) {
    setConfirmReset(null);
    const done: ExportRow[] = [];
    const skipped: Result['skipped'] = [];
    const todo: AccessRow[] = [];
    for (const r of targets) {
      if (!r.user) skipped.push({ name: r.name, reason: 'Has no login yet' });
      else if (r.status === 'left') skipped.push({ name: r.name, reason: 'Has left the company' });
      else if (r.roles.includes('admin') && !actorIsAdmin)
        skipped.push({ name: r.name, reason: 'Only an administrator can reset an administrator' });
      else if (!r.employeeId)
        skipped.push({ name: r.name, reason: 'Reset this account from its Edit window' });
      else todo.push(r);
    }
    // ponytail: one request per person (there is no bulk reset endpoint); fine at ~250 people.
    for (const [i, r] of todo.entries()) {
      setBusy(`Resetting ${i + 1} of ${todo.length}…`);
      try {
        const out = await api<{ username: string }>(`/api/v1/admin/logins/${r.employeeId}/reset`, {
          method: 'POST',
          body: JSON.stringify({ temporaryPassword: password }),
        });
        done.push({
          username: out.username,
          code: r.code,
          name: r.name,
          role: rolesText(r),
          password,
          status: NEW_STATUS,
        });
      } catch (e) {
        skipped.push({ name: r.name, reason: errText(e, 'Could not reset') });
      }
    }
    setBusy(null);
    setSelected(new Set());
    setResult({ kind: 'reset', rows: done, skipped, workbook: null, exported: false });
    toast(
      `Reset ${plural(done.length, 'password')}` +
        (skipped.length ? `, skipped ${skipped.length}.` : '.'),
      done.length > 0,
    );
    refresh();
  }

  function exportSelection(targets: AccessRow[]) {
    if (targets.length === 0) return void exportAll();
    downloadCsv(
      targets.map((r) => ({
        username: r.username,
        code: r.code,
        name: r.name,
        role: r.status === 'none' ? '' : rolesText(r),
        status: STATUS_LABEL[r.status],
      })),
      'sns-logins',
    );
    toast(`Exported ${plural(targets.length, 'person', 'people')}. No passwords included.`);
  }

  async function exportAll() {
    setExporting(true);
    try {
      const res = await fetch('/api/v1/admin/logins/export.xlsx', { credentials: 'include' });
      if (!res.ok) throw new Error('Could not export the login list.');
      const bytes = new Uint8Array(await res.arrayBuffer());
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      downloadBase64(
        btoa(bin),
        /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ??
          'sns-login-list.xlsx',
        XLSX_MIME,
      );
      toast('Login list downloaded. It has no passwords.');
    } catch (e) {
      toast(errText(e, 'Could not export the login list.'), false);
    } finally {
      setExporting(false);
    }
  }

  function exportResult() {
    if (!result) return;
    downloadCsv(result.rows, result.kind === 'created' ? 'sns-new-logins' : 'sns-password-resets');
    setResult({ ...result, exported: true });
  }
  function closeResult() {
    if (
      result &&
      result.rows.length &&
      !result.exported &&
      !window.confirm('Close without exporting? The temporary passwords will not be shown again.')
    )
      return;
    setResult(null);
  }

  async function openEdit(r: AccessRow) {
    setEditError(null);
    const u = r.user;
    const draft: EditDraft = {
      row: r,
      loading: !u && r.employeeId !== null,
      firstName: u?.firstName ?? r.name.split(' ')[0] ?? '',
      lastName: u?.lastName ?? r.name.split(' ').slice(1).join(' '),
      email: r.email ?? '',
      originalEmail: r.email ?? '',
      username: r.username ?? '',
      employeeCode: r.code ?? '',
      originalCode: r.code ?? '',
      version: u?.employeeVersion ?? null,
      roles: [...r.roles],
      originalRoles: [...r.roles],
    };
    setEditing(draft);
    if (!draft.loading || !r.employeeId) return;
    try {
      const e = await api<EmployeeDetail>(`/api/v1/employees/${r.employeeId}`);
      setEditing((d) =>
        d && d.row.key === r.key
          ? {
              ...d,
              loading: false,
              firstName: e.first_name,
              lastName: e.last_name,
              email: e.work_email,
              originalEmail: e.work_email,
              employeeCode: e.employee_code,
              originalCode: e.employee_code,
              version: e.version,
            }
          : d,
      );
    } catch (err) {
      setEditing((d) => (d ? { ...d, loading: false } : d));
      setEditError(errText(err, 'Could not load this person.'));
    }
  }

  async function saveEdit() {
    if (!editing || saving) return;
    const e = editing;
    const u = e.row.user;
    const emailChanged = e.email.trim() !== e.originalEmail;
    if (u && !e.roles.length) return setEditError('Choose at least one role for this person.');
    if (e.row.employeeId && (!e.firstName.trim() || !e.lastName.trim()))
      return setEditError('First and last name cannot be empty.');
    if (emailChanged && e.email.trim() && !e.email.includes('@'))
      return setEditError(
        'That does not look like an email address. Leave it empty if they have none.',
      );
    if (e.employeeCode.trim() && e.employeeCode.trim().length < 2)
      return setEditError('An employee ID needs at least 2 characters.');
    setSaving(true);
    setEditError(null);
    try {
      let message = 'Saved.';
      if (u) {
        const patch = await api<{ message?: string }>(`/api/v1/admin/users/${u.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            firstName: e.firstName.trim() || undefined,
            lastName: e.lastName.trim() || undefined,
            // Left out when unchanged or blank, so a stand-in email is never overwritten.
            email: emailChanged && e.email.trim() ? e.email.trim() : undefined,
            username: e.username.trim() || undefined,
            employeeCode: e.employeeCode.trim() || undefined,
            ...(e.version != null ? { expectedVersion: e.version } : {}),
          }),
        });
        message = patch.message ?? message;
        const rolesChanged =
          e.roles.length !== e.originalRoles.length ||
          e.roles.some((r) => !e.originalRoles.includes(r));
        if (rolesChanged && canEditRoleSet(actorIsAdmin, e.originalRoles)) {
          await api(`/api/v1/admin/users/${u.id}/roles`, {
            method: 'PUT',
            body: JSON.stringify({ roles: e.roles }),
          });
        }
      } else if (e.row.employeeId && e.version != null) {
        await api(`/api/v1/employees/${e.row.employeeId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            firstName: e.firstName.trim(),
            lastName: e.lastName.trim(),
            ...(emailChanged && e.email.trim() ? { workEmail: e.email.trim() } : {}),
            ...(e.employeeCode.trim() && e.employeeCode.trim() !== e.originalCode
              ? { employeeCode: e.employeeCode.trim() }
              : {}),
            expectedVersion: e.version,
          }),
        });
      }
      toast(message);
      setEditing(null);
      refresh();
    } catch (err) {
      const msg = errText(err, 'Could not save.');
      setEditError(msg);
      toast(msg, false);
    } finally {
      setSaving(false);
    }
  }

  async function run(path: string, method: string, ok: string, body: unknown = {}) {
    try {
      await api(path, { method, body: JSON.stringify(body) });
      toast(ok);
      setEditing(null);
      refresh();
    } catch (e) {
      toast(errText(e, 'Could not save.'), false);
    }
  }

  async function removeAccount() {
    if (!removing) return;
    const u = removing.user;
    const left = u.status === 'exited';
    if (!left && removing.reason.trim().length < 3) {
      setRemoving({ ...removing, error: 'Type a short reason, for example "Resigned".' });
      return;
    }
    const who = u.name ?? u.email ?? 'This person';
    try {
      if (u.employeeId && u.employeeVersion != null) {
        await api(`/api/v1/employees/${u.employeeId}/${left ? 'reactivate' : 'deactivate'}`, {
          method: 'POST',
          body: JSON.stringify(
            left
              ? { expectedVersion: u.employeeVersion }
              : {
                  reason: removing.reason.trim(),
                  exitedOn: todayLocal(),
                  expectedVersion: u.employeeVersion,
                },
          ),
        });
        toast(
          left
            ? `${who} can sign in again.`
            : `${who} is marked as left and cannot sign in. Their leave history is kept.`,
        );
      } else {
        await api(`/api/v1/admin/users/${u.id}/disabled`, {
          method: 'PUT',
          body: JSON.stringify({ disabled: !u.isDisabled }),
        });
        toast(u.isDisabled ? 'Account enabled.' : 'Account disabled and signed out.');
      }
      setRemoving(null);
      setEditing(null);
      refresh();
    } catch (e) {
      setRemoving({ ...removing, error: errText(e, 'Could not update the account.') });
    }
  }

  function startAdd() {
    setAdding({
      firstName: '',
      lastName: '',
      workEmail: '',
      username: '',
      employeeCode: usersQ.data?.nextEmployeeCode ?? '',
      departmentId: '',
      jobTitleId: '',
      employmentTypeId: '',
      locationId: '',
      joinedOn: todayLocal(),
      hireBackground: 'experienced',
      roles: ['employee'],
    });
  }

  async function addAccount() {
    if (!adding || saving) return;
    const a = {
      ...adding,
      departmentId: adding.departmentId || org.data?.departments[0]?.id || '',
      jobTitleId: adding.jobTitleId || org.data?.jobTitles[0]?.id || '',
      employmentTypeId: adding.employmentTypeId || org.data?.employmentTypes[0]?.id || '',
      locationId: adding.locationId || org.data?.locations[0]?.id || '',
    };
    const missing = [
      !a.firstName.trim() && 'first name',
      !a.lastName.trim() && 'last name',
      a.employeeCode.trim().length < 2 && 'employee ID',
      !a.departmentId && 'department',
      !a.jobTitleId && 'job title',
      !a.employmentTypeId && 'employment type',
      !a.locationId && 'location',
      !a.roles.length && 'at least one role',
    ].filter(Boolean);
    if (missing.length) {
      setEditError(`Please fill in: ${missing.join(', ')}.`);
      return;
    }
    if (a.workEmail.trim() && !a.workEmail.includes('@')) {
      setEditError('That does not look like an email address. Leave it empty if they have none.');
      return;
    }
    setSaving(true);
    setEditError(null);
    try {
      const r = await api<{ temporaryPassword: string | null }>('/api/v1/employees', {
        method: 'POST',
        body: JSON.stringify({
          employeeCode: a.employeeCode.trim(),
          firstName: a.firstName.trim(),
          lastName: a.lastName.trim(),
          workEmail: a.workEmail.trim() || undefined,
          username: a.username.trim() || undefined,
          joinedOn: a.joinedOn,
          locationId: a.locationId,
          departmentId: a.departmentId,
          jobTitleId: a.jobTitleId,
          employmentTypeId: a.employmentTypeId,
          createAccount: true,
          hireBackground: a.hireBackground,
          roles: a.roles,
        }),
      });
      const name = `${a.firstName.trim()} ${a.lastName.trim()}`;
      if (r.temporaryPassword) {
        setResult({
          kind: 'created',
          rows: [
            {
              username: a.username.trim() || a.employeeCode.trim().toLowerCase(),
              code: a.employeeCode.trim(),
              name,
              role: a.roles.map(roleName).join(', '),
              password: r.temporaryPassword,
              status: NEW_STATUS,
            },
          ],
          skipped: [],
          workbook: null,
          exported: false,
        });
      }
      toast(`${name} is added and can sign in.`);
      setAdding(null);
      refresh();
    } catch (e) {
      setEditError(errText(e, 'Could not add the account.'));
    } finally {
      setSaving(false);
    }
  }

  if (usersQ.isLoading || loginsQ.isLoading) {
    return (
      <div className="access" aria-busy="true">
        <Skeleton rows={10} />
      </div>
    );
  }
  const failed = usersQ.isError ? usersQ : loginsQ.isError ? loginsQ : null;
  if (failed || !usersQ.data || !loginsQ.data) {
    return (
      <ErrorState
        title="Could not load users"
        body={failed?.error instanceof Error ? failed.error.message : 'Try again in a moment.'}
        onRetry={() => {
          void usersQ.refetch();
          void loginsQ.refetch();
        }}
      />
    );
  }
  const { roles } = usersQ.data;
  const noIdCount = loginsQ.data.nonStandardCodeCount;
  const readyCount = rows.filter(readyForLogin).length;
  const counts: Record<StatusFilter, number> = {
    all: rows.length,
    none: rows.filter((r) => matchesStatus(r, 'none')).length,
    active: rows.filter((r) => matchesStatus(r, 'active')).length,
    disabled: rows.filter((r) => matchesStatus(r, 'disabled')).length,
  };
  const allShownSelected = shown.length > 0 && shown.every((r) => selected.has(r.key));
  const attention: AttentionItem[] = [
    ...(noIdCount
      ? [
          {
            key: 'ids',
            text: `${plural(noIdCount, 'person has', 'people have')} no employee ID yet, so they cannot get a login.`,
            action: { label: 'Assign IDs', onClick: () => setAssigning(true) },
          },
        ]
      : []),
    ...(readyCount
      ? [
          {
            key: 'logins',
            text: `${plural(readyCount, 'person has', 'people have')} no login, so they cannot apply for leave.`,
            action: { label: 'Select them', onClick: selectWithoutLogin },
          },
        ]
      : []),
  ];

  const roleBoxes = (
    value: string[],
    onChange: (next: string[]) => void,
    locked: (code: string) => boolean,
  ) => (
    <fieldset className="roles">
      <legend className="small">Roles</legend>
      {roles.map((r) => (
        <label key={r.code}>
          <input
            type="checkbox"
            disabled={locked(r.code)}
            checked={value.includes(r.code)}
            onChange={(ev) =>
              onChange(ev.target.checked ? [...value, r.code] : value.filter((x) => x !== r.code))
            }
          />
          <span>
            <strong>{r.name}</strong>
            <span className="muted small"> — {r.description}</span>
            {locked(r.code) ? (
              <span className="muted small"> (only an administrator can change this)</span>
            ) : null}
          </span>
        </label>
      ))}
    </fieldset>
  );

  return (
    <div className="access">
      <AttentionDialog storageKey="users-access" items={attention} />

      <div className="access-head">
        <p className="page-bar-desc">
          Everyone in the company, with or without a sign-in. Tick people to create logins, reset
          passwords, or export the list. Temporary passwords must be changed at first sign-in and
          are shown only once.
        </p>
        <div className="actions">
          <Button onClick={() => void exportAll()} aria-busy={exporting}>
            {exporting ? 'Preparing…' : 'Export full list'}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              setEditError(null);
              startAdd();
            }}
          >
            Add person
          </Button>
        </div>
      </div>

      {noIdCount > 0 ? (
        <div className="notice" role="note">
          <span>
            <strong>{plural(noIdCount, 'person has', 'people have')} no employee ID yet</strong>{' '}
            (for example new interns). They get the next IDs in the company sequence, then they can
            be given a login.
          </span>
          <Button size="sm" onClick={() => setAssigning(true)}>
            Assign employee IDs
          </Button>
        </div>
      ) : null}

      <section className="card">
        <div className="toolbar">
          <input
            className="input grow"
            type="search"
            aria-label="Search people"
            placeholder="Search name, employee ID, username, email or role"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {loginsQ.data.departments.length > 1 ? (
            <Select
              aria-label="Department"
              value={dept}
              options={[
                { value: ALL, label: 'All departments' },
                ...loginsQ.data.departments.map((d) => ({ value: d.id, label: d.name })),
              ]}
              onChange={setDept}
            />
          ) : null}
        </div>
        <div className="toolbar chips-row" role="group" aria-label="Filter by login status">
          {STATUS_CHIPS.map((c) => (
            <button
              key={c.value}
              type="button"
              className="chip"
              aria-pressed={statusF === c.value}
              onClick={() => setStatusF(c.value)}
            >
              {c.label} <span className="count">{counts[c.value]}</span>
            </button>
          ))}
          <span className="spacer" />
          <Button size="sm" variant="ghost" onClick={selectWithoutLogin}>
            Select all without login ({readyCount})
          </Button>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            title="No people yet"
            body="Add the first person with Add person, or import employees from the People page."
          />
        ) : shown.length === 0 ? (
          <EmptyState title="No one matches" body="Try a different search, or choose All above." />
        ) : (
          <table className="access-table">
            <thead>
              <tr>
                <th className="check">
                  <input
                    type="checkbox"
                    aria-label="Select everyone shown"
                    checked={allShownSelected}
                    onChange={() => {
                      setProblem(null);
                      setSelected((s) => {
                        const n = new Set(s);
                        for (const r of shown) {
                          if (allShownSelected) n.delete(r.key);
                          else n.add(r.key);
                        }
                        return n;
                      });
                    }}
                  />
                </th>
                <th>Name</th>
                <th>Employee ID</th>
                <th>Username</th>
                <th>Roles</th>
                <th>Login</th>
                <th>Last sign-in</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const self = r.user?.id === me.id;
                return (
                  <tr key={r.key} className={selected.has(r.key) ? 'sel' : ''}>
                    <td className="check">
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.name}`}
                        checked={selected.has(r.key)}
                        onChange={() => toggle(r.key)}
                      />
                    </td>
                    <td className="name">
                      <strong>{r.name}</strong>
                      {self ? <span className="muted small"> (you)</span> : null}
                      <div className="muted small">
                        {[r.email ?? 'Email not set', departmentLabel(r.departmentName)].join(
                          ' · ',
                        )}
                      </div>
                    </td>
                    <td data-label="Employee ID" className="mono">
                      {r.codeNeedsAssigning || !r.code ? (
                        <button
                          type="button"
                          className="tag warn as-link"
                          onClick={() => setAssigning(true)}
                        >
                          Needs ID
                        </button>
                      ) : (
                        r.code
                      )}
                    </td>
                    <td data-label="Username" className="mono">
                      {r.username ?? <span className="muted">—</span>}
                    </td>
                    <td data-label="Roles" className="small">
                      {r.user ? rolesText(r) : <span className="muted">—</span>}
                    </td>
                    <td data-label="Login">
                      <span className={`tag ${r.status}`}>{STATUS_LABEL[r.status]}</span>
                    </td>
                    <td data-label="Last sign-in" className="small">
                      {r.lastLoginAt ? (
                        formatRelativeTime(r.lastLoginAt)
                      ) : (
                        <span className="muted">{r.user ? 'Never' : '—'}</span>
                      )}
                    </td>
                    <td className="row-actions">
                      <Button size="sm" onClick={() => void openEdit(r)}>
                        Edit
                      </Button>
                      {r.status === 'none' ? (
                        <Button size="sm" onClick={() => void createLogins([r])}>
                          Create login
                        </Button>
                      ) : r.user && !self && r.status !== 'left' ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            r.employeeId ? askReset([r]) : r.user && setPwFor(r.user)
                          }
                        >
                          Reset password
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        <div className={`bulkbar${selected.size ? ' on' : ''}`} aria-label="Bulk actions">
          <div className="bulk-count">
            {selected.size ? (
              <>
                <strong>{selected.size} selected</strong>{' '}
                <button type="button" className="linkish" onClick={() => setSelected(new Set())}>
                  Clear
                </button>
              </>
            ) : (
              <span className="muted">Tick people to act on several at once</span>
            )}
          </div>
          <label htmlFor="access-pw" className="small">
            Temporary password
          </label>
          <PasswordField
            id="access-pw"
            inputRef={pwRef}
            value={password}
            onChange={(v) => {
              setProblem(null);
              setPassword(v);
            }}
            show={showPw}
            onToggle={() => setShowPw(!showPw)}
          />
          <Button
            variant="primary"
            aria-busy={busy !== null}
            onClick={() => void createLogins(selectedRows)}
          >
            Create logins
          </Button>
          <Button aria-busy={busy !== null} onClick={() => askReset(selectedRows)}>
            Reset password
          </Button>
          <Button onClick={() => exportSelection(selectedRows)}>Export to Excel</Button>
          {busy ? (
            <div className="busy" role="status">
              <span className="progress" aria-hidden="true" />
              {busy}
            </div>
          ) : null}
          {problem ? (
            <div className="form-error" role="alert">
              {problem}
            </div>
          ) : null}
        </div>
      </section>

      {confirmReset ? (
        <Dialog
          title={`Reset ${plural(confirmReset.filter((r) => r.user).length, 'password')}?`}
          onClose={() => setConfirmReset(null)}
          footer={
            <>
              <Button onClick={() => setConfirmReset(null)}>Cancel</Button>
              <Button variant="primary" onClick={() => void resetPasswords(confirmReset)}>
                Reset and sign them out
              </Button>
            </>
          }
        >
          <p className="dialog-p">
            Each person’s password becomes the temporary password from the bar below the table. They
            are signed out everywhere and must choose a new password at next sign-in.
          </p>
          <p className="muted small dialog-p">
            {confirmReset
              .filter((r) => r.user)
              .map((r) => r.name)
              .join(', ')}
          </p>
        </Dialog>
      ) : null}

      {result ? (
        <Dialog
          title={
            result.kind === 'created'
              ? `${plural(result.rows.length, 'login')} created`
              : `${plural(result.rows.length, 'password')} reset`
          }
          width={640}
          onClose={closeResult}
          footer={
            <>
              {result.workbook ? (
                <Button
                  onClick={() => {
                    downloadBase64(result.workbook!.base64, result.workbook!.filename, XLSX_MIME);
                    setResult({ ...result, exported: true });
                  }}
                >
                  Download .xlsx
                </Button>
              ) : null}
              {result.rows.length ? (
                <Button variant="primary" onClick={exportResult}>
                  Export to Excel
                </Button>
              ) : null}
              <Button onClick={closeResult}>Done</Button>
            </>
          }
        >
          {result.rows.length ? (
            <>
              <div className="warn-box" role="note">
                <strong>Export now.</strong> Temporary passwords are shown only in this window. They
                are not stored and cannot be looked up later.
              </div>
              <div className="result-scroll">
                <table className="result-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Username</th>
                      <th>Employee ID</th>
                      <th>Temporary password</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((r) => (
                      <tr key={`${r.username}-${r.name}`}>
                        <td>{r.name}</td>
                        <td className="mono">{r.username}</td>
                        <td className="mono">{r.code ?? '—'}</td>
                        <td className="mono">{r.password}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted small dialog-p">
                They sign in with the username (or employee ID) and must change the password
                straight away.
              </p>
            </>
          ) : (
            <p className="dialog-p">Nothing was changed.</p>
          )}
          {result.skipped.length ? (
            <>
              <h3 className="dialog-h">Skipped ({result.skipped.length})</h3>
              <ul className="skipped">
                {result.skipped.map((s, i) => (
                  <li key={`${s.name}-${i}`}>
                    <strong>{s.name}</strong> — {s.reason}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </Dialog>
      ) : null}

      {editing ? (
        <Dialog
          title={`Edit ${editing.row.name}`}
          width={600}
          onClose={() => setEditing(null)}
          footer={
            <>
              <Button onClick={() => setEditing(null)}>Cancel</Button>
              <Button
                variant="primary"
                aria-busy={saving}
                onClick={() =>
                  editing.loading ? toast('Still loading this person…', false) : void saveEdit()
                }
              >
                {saving ? 'Saving…' : 'Save'}
              </Button>
            </>
          }
        >
          {editing.loading ? (
            <Skeleton rows={4} />
          ) : (
            <div className="editform">
              {editing.row.employeeId ? (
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
                    Work email (optional)
                    <input
                      className="input"
                      type="email"
                      placeholder="Email not set"
                      value={editing.email}
                      onChange={(e) => setEditing({ ...editing, email: e.target.value })}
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
                  {editing.row.user ? (
                    <label className="small">
                      Username
                      <input
                        className="input"
                        autoComplete="off"
                        value={editing.username}
                        onChange={(e) => setEditing({ ...editing, username: e.target.value })}
                      />
                    </label>
                  ) : null}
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

              {editing.row.user ? (
                canEditRoleSet(actorIsAdmin, editing.originalRoles) ? (
                  roleBoxes(
                    editing.roles,
                    (next) => setEditing({ ...editing, roles: next }),
                    (code) => roleChoiceLocked(actorIsAdmin, code),
                  )
                ) : (
                  <p className="muted small">
                    Only an administrator can change an administrator’s roles.
                  </p>
                )
              ) : null}

              <section className="access-box">
                <h3 className="dialog-h">Sign-in</h3>
                {editing.row.user ? (
                  <EditAccess
                    user={editing.row.user}
                    status={editing.row.status}
                    self={editing.row.user.id === me.id}
                    canReset={actorIsAdmin || !editing.row.roles.includes('admin')}
                    onReset={() => {
                      const r = editing.row;
                      setEditing(null);
                      if (r.employeeId) askReset([r]);
                      else if (r.user) setPwFor(r.user);
                    }}
                    onRemove={() => setRemoving({ user: editing.row.user!, reason: '' })}
                    run={run}
                  />
                ) : editing.row.codeNeedsAssigning || !editing.row.code ? (
                  <p className="small">
                    No login yet. They need an employee ID first.{' '}
                    <button
                      type="button"
                      className="linkish"
                      onClick={() => {
                        setEditing(null);
                        setAssigning(true);
                      }}
                    >
                      Assign employee IDs
                    </button>
                  </p>
                ) : (
                  <div className="create-login">
                    <p className="small">
                      No login yet. Create one with this temporary password; they must change it at
                      first sign-in.
                    </p>
                    <PasswordField
                      id="edit-pw"
                      value={password}
                      onChange={setPassword}
                      show={showPw}
                      onToggle={() => setShowPw(!showPw)}
                    />
                    <Button
                      onClick={() => {
                        const r = editing.row;
                        if (passwordProblem(password)) {
                          toast(passwordProblem(password)!, false);
                          return;
                        }
                        setEditing(null);
                        void createLogins([r]);
                      }}
                    >
                      Create login
                    </Button>
                  </div>
                )}
              </section>
              {editError ? (
                <div className="form-error" role="alert">
                  {editError}
                </div>
              ) : null}
            </div>
          )}
        </Dialog>
      ) : null}

      {adding ? (
        <Dialog
          title="Add person"
          width={620}
          onClose={() => setAdding(null)}
          footer={
            <>
              <Button onClick={() => setAdding(null)}>Cancel</Button>
              <Button variant="primary" aria-busy={saving} onClick={() => void addAccount()}>
                {saving ? 'Adding…' : 'Add and create sign-in'}
              </Button>
            </>
          }
        >
          {org.isLoading ? (
            <Skeleton rows={5} />
          ) : org.isError ? (
            <ErrorState
              title="Could not load departments"
              body="Try again in a moment."
              onRetry={() => void org.refetch()}
            />
          ) : (
            <div className="editform">
              <p className="muted small dialog-p">
                Creates the employee and their sign-in. A random temporary password is shown once;
                they change it at first sign-in.
              </p>
              <div className="grid">
                {(
                  [
                    ['firstName', 'First name'],
                    ['lastName', 'Last name'],
                    ['workEmail', 'Work email (optional)'],
                    ['username', 'Username (optional)'],
                    ['employeeCode', 'Employee ID (next one filled in)'],
                  ] as const
                ).map(([k, label]) => (
                  <label className="small" key={k}>
                    {label}
                    <input
                      className="input"
                      type={k === 'workEmail' ? 'email' : 'text'}
                      autoComplete="off"
                      value={adding[k]}
                      onChange={(e) => setAdding({ ...adding, [k]: e.target.value })}
                    />
                  </label>
                ))}
                {(
                  [
                    ['departmentId', 'Department', org.data?.departments],
                    ['jobTitleId', 'Job title', org.data?.jobTitles],
                    ['employmentTypeId', 'Employment type', org.data?.employmentTypes],
                    ['locationId', 'Location', org.data?.locations],
                  ] as const
                ).map(([k, label, list]) => (
                  <label className="small" key={k}>
                    {label}
                    <Select
                      fullWidth
                      aria-label={label}
                      value={adding[k] || list?.[0]?.id || ''}
                      options={(list ?? []).map((d) => ({ value: d.id, label: d.name }))}
                      onChange={(v) => setAdding({ ...adding, [k]: v })}
                    />
                  </label>
                ))}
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
                    onChange={(v) =>
                      setAdding({
                        ...adding,
                        hireBackground: v === 'fresher' ? 'fresher' : 'experienced',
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
              {roleBoxes(
                adding.roles,
                (next) => setAdding({ ...adding, roles: next }),
                (code) => roleChoiceLocked(actorIsAdmin, code),
              )}
              {editError ? (
                <div className="form-error" role="alert">
                  {editError}
                </div>
              ) : null}
            </div>
          )}
        </Dialog>
      ) : null}

      {removing ? (
        <Dialog
          title={`${removing.user.status === 'exited' ? 'Restore' : 'Remove'} ${removing.user.name ?? removing.user.email ?? 'account'}`}
          onClose={() => setRemoving(null)}
          footer={
            <>
              <Button onClick={() => setRemoving(null)}>Cancel</Button>
              <Button
                variant={removing.user.status === 'exited' ? 'primary' : 'danger'}
                onClick={() => void removeAccount()}
              >
                {removing.user.status === 'exited' ? 'Restore access' : 'Mark as left'}
              </Button>
            </>
          }
        >
          {removing.user.status === 'exited' ? (
            <p className="dialog-p">They can sign in again. Their old leave history stays.</p>
          ) : (
            <>
              <p className="dialog-p">
                They will be marked as left, signed out everywhere, and cannot sign in. Nothing is
                deleted: their record and leave history stay, and you can restore them later.
              </p>
              <label className="small field-col">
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
            </>
          )}
          {removing.error ? (
            <div className="form-error" role="alert">
              {removing.error}
            </div>
          ) : null}
        </Dialog>
      ) : null}

      {pwFor ? (
        <TempPasswordDialog
          name={pwFor.name ?? pwFor.email ?? 'this person'}
          accountId={pwFor.id}
          employeeId={null}
          onClose={() => setPwFor(null)}
          onDone={(r) => {
            setResult({
              kind: 'reset',
              rows: [
                {
                  username: r.username ?? pwFor.username ?? pwFor.email,
                  code: pwFor.employeeCode,
                  name: pwFor.name ?? pwFor.email ?? 'Account',
                  role: pwFor.roles.map(roleName).join(', '),
                  password: r.password,
                  status: NEW_STATUS,
                },
              ],
              skipped: [],
              workbook: null,
              exported: false,
            });
            setPwFor(null);
            refresh();
          }}
        />
      ) : null}
      {assigning ? <AssignDialog onClose={() => setAssigning(false)} onDone={refresh} /> : null}

      <style>{`
        .access { display:flex; flex-direction:column; gap:16px; }
        .access-head { display:flex; justify-content:space-between; gap:16px; align-items:flex-start; flex-wrap:wrap; }
        .access-head .page-bar-desc { margin:0; max-width:68ch; }
        .access .actions { display:flex; flex-wrap:wrap; gap:8px; }
        .access .card { background:var(--surface-default,#fff); border:1px solid var(--border-subtle); border-radius:12px; padding:16px 18px; }
        .access .notice { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; background:var(--status-pending-bg,#fffaeb); border:1px solid var(--status-pending-border,#fedf89); color:var(--status-pending-fg,#93370d); border-radius:10px; padding:10px 14px; font-size:13.5px; }
        .access .toolbar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:10px; }
        .access .toolbar .grow { flex:1 1 280px; min-width:0; }
        .access .chips-row .count { color:var(--text-tertiary); font-weight:500; margin-left:4px; }
        .access .spacer { flex:1; }
        .linkish { background:none; border:0; padding:0; color:var(--accent-default,#4f46e5); text-decoration:underline; cursor:pointer; font:inherit; }
        .access-table { width:100%; border-collapse:collapse; }
        .access-table th { text-align:left; font-size:12px; color:var(--text-tertiary); font-weight:600; padding:8px; white-space:nowrap; border-bottom:1px solid var(--border-subtle); }
        .access-table td { padding:10px 8px; border-top:1px solid var(--border-subtle); vertical-align:middle; font-size:13.5px; }
        .access-table tr.sel td { background:var(--surface-selected,#f5f7ff); }
        .access-table .check { width:36px; }
        .access-table .check input { width:18px; height:18px; }
        .access-table .row-actions { white-space:nowrap; text-align:right; }
        .access-table .row-actions .btn + .btn { margin-left:6px; }
        .access .muted { color:var(--text-secondary); }
        .access .small, .modal-body .small { font-size:12.5px; }
        .access .mono, .modal-body .mono { font-family:'JetBrains Mono',monospace; font-size:12.5px; }
        .tag { display:inline-block; border-radius:999px; padding:2px 9px; font-size:12px; white-space:nowrap; border:0; }
        .tag.active { background:var(--status-approved-bg); color:var(--status-approved-fg); }
        .tag.must_change, .tag.warn { background:var(--status-pending-bg); color:var(--status-pending-fg); }
        .tag.none, .tag.left { background:var(--status-neutral-bg); color:var(--status-neutral-fg); }
        .tag.disabled { background:var(--status-rejected-bg); color:var(--status-rejected-fg); }
        .tag.as-link { cursor:pointer; font-family:inherit; }
        .access .bulkbar { position:sticky; bottom:0; z-index:2; display:flex; flex-wrap:wrap; gap:8px; align-items:center; background:var(--surface-default,#fff); border-top:1px solid var(--border-subtle); padding:12px 0 2px; margin-top:8px; }
        .access .bulkbar.on { box-shadow:0 -8px 16px -12px rgba(20,20,24,.25); }
        .access .bulk-count { flex:1 1 200px; font-size:13.5px; }
        .pwfield { display:inline-flex; gap:6px; align-items:center; }
        .pwfield .input { width:190px; }
        .access .busy { flex-basis:100%; display:flex; flex-direction:column; gap:6px; font-size:13px; color:var(--text-secondary); }
        .access .progress { height:4px; border-radius:2px; background:linear-gradient(90deg,var(--accent-subtle-bg,#c7d2fe) 0 30%,var(--accent-default,#4f46e5) 30% 60%,var(--accent-subtle-bg,#c7d2fe) 60%); background-size:200% 100%; animation:access-slide 1s linear infinite; }
        @keyframes access-slide { from { background-position:200% 0; } to { background-position:0 0; } }
        @media (prefers-reduced-motion: reduce) { .access .progress { animation:none; } }
        .form-error { flex-basis:100%; color:var(--status-rejected-fg,#b42318); font-size:13px; }
        .sr-only { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
        .dialog-p { margin:0 0 10px; font-size:13.5px; }
        .dialog-h { margin:12px 0 6px; font-size:13.5px; }
        .warn-box { background:var(--status-pending-bg,#fffaeb); border:1px solid var(--status-pending-border,#fedf89); color:var(--status-pending-fg,#93370d); border-radius:10px; padding:10px 12px; font-size:13.5px; margin-bottom:10px; }
        .result-scroll { max-height:46vh; overflow:auto; border:1px solid var(--border-subtle); border-radius:8px; }
        .result-table { width:100%; border-collapse:collapse; font-size:13px; }
        .result-table th { position:sticky; top:0; background:var(--surface-raised,#fafaf9); text-align:left; padding:6px 8px; font-size:12px; }
        .result-table td { padding:6px 8px; border-top:1px solid var(--border-subtle); }
        .skipped { margin:0; padding-left:18px; font-size:13px; }
        .editform { display:flex; flex-direction:column; gap:12px; }
        .editform .grid { display:grid; grid-template-columns:1fr 1fr; gap:10px 12px; }
        .editform label.small, .field-col { display:flex; flex-direction:column; gap:4px; }
        .editform .roles { border:0; margin:0; padding:0; display:flex; flex-direction:column; gap:6px; }
        .editform .roles legend { font-weight:600; margin-bottom:4px; padding:0; }
        .editform .roles label { display:flex; gap:8px; align-items:flex-start; font-size:13px; }
        .access-box { border-top:1px solid var(--border-subtle); padding-top:4px; }
        .access-box .actions { display:flex; flex-wrap:wrap; gap:6px; }
        .create-login { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
        .create-login p { flex-basis:100%; margin:0; }
        @media (max-width: 760px) {
          .access .card { padding:12px; }
          .access-table thead { display:none; }
          .access-table, .access-table tbody { display:block; }
          .access-table tr { display:grid; grid-template-columns:36px 1fr; gap:2px 8px; padding:12px 4px; border-top:1px solid var(--border-subtle); }
          .access-table td { border:0; padding:2px 0; }
          .access-table td.check { grid-row:span 7; padding-top:4px; }
          .access-table td[data-label] { display:flex; justify-content:space-between; gap:12px; }
          .access-table td[data-label]::before { content:attr(data-label); color:var(--text-tertiary); font-size:12px; font-family:var(--font-body); }
          .access-table .row-actions { text-align:left; padding-top:8px; display:flex; gap:8px; flex-wrap:wrap; }
          .access-table .row-actions .btn + .btn { margin-left:0; }
          .access .btn, .access .chip, .modal .btn { min-height:40px; }
          .access .bulkbar { margin:8px -12px 0; padding:10px 12px; position:static; }
          .access .bulkbar.on { position:sticky; }
          .access .bulkbar .bulk-count { flex-basis:100%; }
          .pwfield { flex:1 1 100%; }
          .pwfield .input { flex:1; width:auto; }
          .editform .grid { grid-template-columns:1fr; }
        }
      `}</style>
    </div>
  );
}

function EditAccess({
  user,
  status,
  self,
  canReset,
  onReset,
  onRemove,
  run,
}: {
  user: AccessUser;
  status: AccessRow['status'];
  self: boolean;
  canReset: boolean;
  onReset: () => void;
  onRemove: () => void;
  run: (path: string, method: string, ok: string, body?: unknown) => Promise<void>;
}) {
  const left = status === 'left';
  return (
    <>
      <p className="small muted dialog-p">
        {STATUS_LABEL[status]} ·{' '}
        {user.lastLoginAt
          ? `last signed in ${formatRelativeTime(user.lastLoginAt)}`
          : 'never signed in'}
        {user.activeSessions ? ` · ${plural(user.activeSessions, 'open session')}` : ''}
        {user.workstationIp ? ` · bound to workstation ${user.workstationIp}` : ''}
      </p>
      <div className="actions">
        {!self && !left && canReset ? (
          <Button size="sm" onClick={onReset}>
            Reset password
          </Button>
        ) : null}
        {!self && !left ? (
          <Button
            size="sm"
            onClick={() =>
              (user.isDisabled ||
                window.confirm(
                  'Disable this sign-in? They are signed out and cannot sign in until re-enabled. Their record stays.',
                )) &&
              void run(
                `/api/v1/admin/users/${user.id}/disabled`,
                'PUT',
                user.isDisabled ? 'Sign-in enabled.' : 'Sign-in disabled and signed out.',
                { disabled: !user.isDisabled },
              )
            }
          >
            {user.isDisabled ? 'Enable sign-in' : 'Disable sign-in'}
          </Button>
        ) : null}
        {user.activeSessions ? (
          <Button
            size="sm"
            onClick={() =>
              void run(
                `/api/v1/admin/users/${user.id}/sign-out-everywhere`,
                'POST',
                'Signed out of other sessions.',
              )
            }
          >
            Sign out everywhere
          </Button>
        ) : null}
        {user.workstationIp ? (
          <Button
            size="sm"
            onClick={() =>
              void run(
                `/api/v1/admin/users/${user.id}/release-workstation`,
                'POST',
                'Workstation released. They can sign in from a new computer.',
              )
            }
          >
            Release workstation
          </Button>
        ) : null}
        {!self ? (
          <Button size="sm" variant={left ? 'secondary' : 'danger'} onClick={onRemove}>
            {left ? 'Restore' : 'Mark as left'}
          </Button>
        ) : null}
      </div>
    </>
  );
}
