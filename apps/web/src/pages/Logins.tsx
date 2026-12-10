import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, EmptyState, ErrorState, Select, Skeleton } from '@sns/ui';
import { api, type Me } from '../api.js';
import { Dialog } from '../Dialog.js';
import { departmentLabel, downloadBase64, formatRelativeTime, XLSX_MIME } from '../format.js';
import { useToast } from '../toast.js';

const DEFAULT_PASSWORD = 'Simonandsons123';
const ALL = 'all';

type Row = {
  employeeId: string;
  code: string | null;
  codeNeedsAssigning: boolean;
  name: string;
  departmentId: string;
  departmentName: string | null;
  reportingOfficer: string | null;
  workEmail: string | null;
  login: null | {
    userId: string;
    username: string | null;
    state: 'active' | 'must_change' | 'disabled';
    lastLoginAt: string | null;
    isAdmin: boolean;
  };
};
type Data = {
  employees: Row[];
  departments: { id: string; name: string }[];
  nonStandardCodeCount: number;
};
type Bulk = {
  created: { employeeId: string; name: string; username: string }[];
  skipped: { employeeId: string; name: string; reason: string }[];
  workbookBase64: string;
  filename: string;
};
type Reset = { username: string; created: boolean; workbookBase64: string; filename: string };
type Preview = {
  items: { employeeId: string; name: string; version: number; proposedCode: string }[];
};

/** The same rule the server applies; the server's own message is shown if it still refuses. */
function passwordProblem(pw: string): string | null {
  if (pw.length < 12)
    return `The temporary password must be at least 12 characters (${pw.length} so far).`;
  if (pw.length > 200) return 'The temporary password must be at most 200 characters.';
  if (pw.trim() !== pw) return 'The temporary password cannot start or end with a space.';
  return null;
}

function PasswordField({
  value,
  onChange,
  show,
  onToggle,
  id,
  inputRef,
}: {
  value: string;
  onChange: (v: string) => void;
  show: boolean;
  onToggle: () => void;
  id: string;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  return (
    <span className="pwfield">
      <input
        id={id}
        ref={inputRef}
        className="input"
        type={show ? 'text' : 'password'}
        autoComplete="new-password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <Button size="sm" type="button" aria-pressed={show} onClick={onToggle}>
        {show ? 'Hide' : 'Show'}
      </Button>
    </span>
  );
}

export function LoginsPage({ me }: { me: Me }) {
  const qc = useQueryClient();
  const toast = useToast();
  const actorIsAdmin = me.roles.includes('admin');
  const q = useQuery({
    queryKey: ['admin-logins'],
    queryFn: () => api<Data>('/api/v1/admin/logins'),
  });
  const [search, setSearch] = useState('');
  const [dept, setDept] = useState(ALL);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [password, setPassword] = useState(DEFAULT_PASSWORD);
  const [show, setShow] = useState(false);
  const [problem, setProblem] = useState<React.ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState<Bulk | null>(null);
  const [resetFor, setResetFor] = useState<Row | null>(null);
  const [assigning, setAssigning] = useState(false);
  const pwRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);

  const rows = useMemo(() => q.data?.employees ?? [], [q.data]);
  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (dept === ALL || r.departmentId === dept) &&
        (!needle ||
          `${r.name} ${r.code ?? ''} ${r.departmentName ?? ''} ${r.reportingOfficer ?? ''} ${r.login?.username ?? ''}`
            .toLowerCase()
            .includes(needle)),
    );
  }, [rows, search, dept]);
  const shownNoLogin = shown.filter((r) => !r.login);
  const allShownSelected =
    shownNoLogin.length > 0 && shownNoLogin.every((r) => selected.has(r.employeeId));

  function toggle(id: string) {
    setProblem(null);
    setSelected((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  }
  function selectEveryoneWithoutLogin() {
    const ids = rows.filter((r) => !r.login && !r.codeNeedsAssigning).map((r) => r.employeeId);
    setProblem(null);
    setSelected(new Set(ids));
    toast(
      ids.length
        ? `Selected ${ids.length} ${ids.length === 1 ? 'person' : 'people'} without a login.`
        : 'Everyone already has a login.',
      ids.length > 0,
    );
  }

  async function create() {
    setResult(null);
    if (selected.size === 0) {
      setProblem(
        <>
          Nobody is selected yet. Tick people in the table, or{' '}
          <button type="button" className="linkish" onClick={selectEveryoneWithoutLogin}>
            select everyone without a login
          </button>
          .
        </>,
      );
      toast('Nobody is selected yet.', false);
      tableRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }
    const bad = passwordProblem(password);
    if (bad) {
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
      return;
    }
    setProblem(null);
    setBusy(true);
    try {
      const r = await api<Bulk>('/api/v1/admin/logins/bulk', {
        method: 'POST',
        body: JSON.stringify({ employeeIds: [...selected], temporaryPassword: password }),
      });
      setResult(r);
      setSelected(new Set());
      toast(
        `Created ${r.created.length} login${r.created.length === 1 ? '' : 's'}` +
          (r.skipped.length ? `, skipped ${r.skipped.length}.` : '.'),
        r.created.length > 0,
      );
      await qc.invalidateQueries({ queryKey: ['admin-logins'] });
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not create the logins.';
      setProblem(`${msg} Nothing was created.`);
      toast(`${msg} Nothing was created.`, false);
    } finally {
      setBusy(false);
    }
  }

  async function exportList() {
    setExporting(true);
    try {
      const res = await fetch('/api/v1/admin/logins/export.xlsx', { credentials: 'include' });
      if (!res.ok) throw new Error('Could not export the login list.');
      const blob = await res.blob();
      const a = Object.assign(document.createElement('a'), {
        href: URL.createObjectURL(blob),
        download:
          /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ??
          'sns-login-list.xlsx',
      });
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast('Login list downloaded. It has no passwords.');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not export the login list.', false);
    } finally {
      setExporting(false);
    }
  }

  function askReset(r: Row) {
    if (r.login?.isAdmin && !actorIsAdmin) {
      toast('Only an administrator can reset an administrator’s password.', false);
      return;
    }
    setResetFor(r);
  }

  if (q.isLoading) return <Skeleton rows={8} />;
  if (q.isError || !q.data) {
    return (
      <ErrorState
        title="Could not load logins"
        body={q.error instanceof Error ? q.error.message : 'Try again in a moment.'}
        onRetry={() => void q.refetch()}
      />
    );
  }
  const withoutLogin = rows.filter((r) => !r.login).length;

  return (
    <div className="logins">
      <div className="title-row">
        <p className="page-bar-desc">
          Give many people a sign-in at once. They sign in with their employee ID and the temporary
          password, and must choose a new password straight away. Download the Excel sheet to hand
          the details out. The password is in that sheet only; it is never stored.
        </p>
        <div className="actions">
          {q.data.nonStandardCodeCount > 0 ? (
            <Button onClick={() => setAssigning(true)}>
              Assign employee IDs ({q.data.nonStandardCodeCount})
            </Button>
          ) : null}
          <Button onClick={() => void exportList()} aria-busy={exporting}>
            {exporting ? 'Preparing…' : 'Export login list'}
          </Button>
        </div>
      </div>

      {q.data.nonStandardCodeCount > 0 ? (
        <div className="notice" role="note">
          {q.data.nonStandardCodeCount}{' '}
          {q.data.nonStandardCodeCount === 1 ? 'person has' : 'people have'} no employee ID yet and
          cannot be given a login until they do.{' '}
          <button type="button" className="linkish" onClick={() => setAssigning(true)}>
            Assign employee IDs
          </button>
        </div>
      ) : null}

      {result ? (
        <section className="card result" role="status" aria-label="Result">
          <h2>
            Created {result.created.length} · Skipped {result.skipped.length}
          </h2>
          {result.created.length ? (
            <p>
              Download the Excel sheet now and give each person their login ID and the temporary
              password. <strong>This is the only copy of the passwords.</strong>
            </p>
          ) : null}
          {result.skipped.length ? (
            <ul className="skipped">
              {result.skipped.map((s) => (
                <li key={s.employeeId}>
                  <strong>{s.name}</strong> — {s.reason}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="actions">
            {result.created.length ? (
              <Button
                variant="primary"
                onClick={() => downloadBase64(result.workbookBase64, result.filename, XLSX_MIME)}
              >
                Download Excel
              </Button>
            ) : null}
            <Button variant="ghost" onClick={() => setResult(null)}>
              Close
            </Button>
          </div>
        </section>
      ) : null}

      <section className="card">
        <div className="toolbar">
          <input
            className="input"
            type="search"
            aria-label="Search employees"
            placeholder="Search name, employee ID, department or officer"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            aria-label="Department"
            value={dept}
            options={[
              { value: ALL, label: 'All departments' },
              ...q.data.departments.map((d) => ({ value: d.id, label: d.name })),
            ]}
            onChange={setDept}
          />
          <Button onClick={selectEveryoneWithoutLogin}>
            Select everyone without a login ({withoutLogin})
          </Button>
        </div>

        {rows.length === 0 ? (
          <EmptyState title="No employees yet" body="Add people from the People page first." />
        ) : shown.length === 0 ? (
          <p className="muted pad">No one matches that search.</p>
        ) : (
          <table ref={tableRef}>
            <thead>
              <tr>
                <th style={{ width: 36 }}>
                  <input
                    type="checkbox"
                    aria-label="Select all shown people without a login"
                    checked={allShownSelected}
                    onChange={() => {
                      setProblem(null);
                      setSelected((s) => {
                        const n = new Set(s);
                        for (const r of shownNoLogin) {
                          if (allShownSelected) n.delete(r.employeeId);
                          else n.add(r.employeeId);
                        }
                        return n;
                      });
                      if (shownNoLogin.length === 0) {
                        toast('Everyone shown already has a login.', false);
                      }
                    }}
                  />
                </th>
                <th>Employee ID</th>
                <th>Name</th>
                <th>Department</th>
                <th>Reporting officer</th>
                <th>Login</th>
                <th>Last sign-in</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.employeeId} className={selected.has(r.employeeId) ? 'sel' : ''}>
                  <td>
                    {r.login ? null : (
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.name}`}
                        checked={selected.has(r.employeeId)}
                        onChange={() => toggle(r.employeeId)}
                      />
                    )}
                  </td>
                  <td className="mono">{r.code ?? <span className="muted">Not assigned</span>}</td>
                  <td>
                    <strong>{r.name}</strong>
                    <div className="muted small">{r.workEmail ?? 'Email not set'}</div>
                  </td>
                  <td>{departmentLabel(r.departmentName)}</td>
                  <td>{r.reportingOfficer ?? <span className="muted">—</span>}</td>
                  <td>
                    {!r.login ? (
                      <span className="tag none">No login</span>
                    ) : r.login.state === 'must_change' ? (
                      <span className="tag warn">Must change password</span>
                    ) : r.login.state === 'disabled' ? (
                      <span className="tag none">Login disabled</span>
                    ) : (
                      <span className="tag ok">Has login</span>
                    )}
                  </td>
                  <td className="small">
                    {r.login?.lastLoginAt ? (
                      formatRelativeTime(r.login.lastLoginAt)
                    ) : (
                      <span className="muted">Never</span>
                    )}
                  </td>
                  <td>
                    {r.login ? (
                      <Button size="sm" onClick={() => askReset(r)}>
                        Reset password
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="bar">
          <label htmlFor="logins-pw" className="small">
            Temporary password
          </label>
          <PasswordField
            id="logins-pw"
            inputRef={pwRef}
            value={password}
            onChange={(v) => {
              setProblem(null);
              setPassword(v);
            }}
            show={show}
            onToggle={() => setShow(!show)}
          />
          <Button variant="primary" onClick={() => void create()} aria-busy={busy}>
            {busy
              ? `Creating ${selected.size} login${selected.size === 1 ? '' : 's'}…`
              : selected.size
                ? `Create ${selected.size} login${selected.size === 1 ? '' : 's'}`
                : 'Create logins'}
          </Button>
          {busy ? (
            <span className="progress" role="progressbar" aria-label="Creating logins" />
          ) : null}
          {problem ? (
            <div className="form-error" role="alert">
              {problem}
            </div>
          ) : null}
        </div>
      </section>

      {resetFor ? (
        <ResetDialog
          row={resetFor}
          onClose={() => setResetFor(null)}
          onDone={() => {
            void qc.invalidateQueries({ queryKey: ['admin-logins'] });
            void qc.invalidateQueries({ queryKey: ['admin-users'] });
          }}
        />
      ) : null}
      {assigning ? (
        <AssignDialog
          onClose={() => setAssigning(false)}
          onDone={() => {
            void qc.invalidateQueries({ queryKey: ['admin-logins'] });
            void qc.invalidateQueries({ queryKey: ['admin-users'] });
          }}
        />
      ) : null}
      <style>{`
        .logins { display:flex; flex-direction:column; gap:16px; }
        .logins .title-row { display:flex; justify-content:space-between; gap:16px; align-items:flex-start; flex-wrap:wrap; }
        .logins .actions { display:flex; flex-wrap:wrap; gap:8px; }
        .logins .card { background:#fff; border:1px solid var(--border-subtle); border-radius:12px; padding:16px 18px; overflow-x:auto; }
        .logins .card h2 { margin:0 0 6px; font-size:15px; }
        .logins .result { border-color:#abefc6; background:#f6fef9; }
        .logins .skipped { margin:6px 0 10px; padding-left:18px; font-size:13px; }
        .logins .notice { background:#fffaeb; border:1px solid #fedf89; color:#93370d; border-radius:10px; padding:10px 14px; font-size:13.5px; }
        .logins .linkish { background:none; border:0; padding:0; color:var(--accent,#4f46e5); text-decoration:underline; cursor:pointer; font:inherit; }
        .logins .toolbar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:8px; }
        .logins .toolbar .input { flex:1 1 260px; min-width:200px; }
        .logins table { width:100%; border-collapse:collapse; }
        .logins th { text-align:left; font-size:12px; color:var(--text-tertiary); font-weight:600; padding:6px 8px; white-space:nowrap; }
        .logins td { padding:8px; border-top:1px solid #f3f3ef; vertical-align:top; font-size:13.5px; }
        .logins tr.sel td { background:#f5f7ff; }
        .logins .muted { color:var(--text-secondary); }
        .logins .small { font-size:12.5px; }
        .logins .pad { padding:16px 4px; }
        .logins .mono { font-family:'JetBrains Mono',monospace; font-size:12.5px; }
        .logins .tag { display:inline-block; border-radius:999px; padding:2px 9px; font-size:12px; white-space:nowrap; }
        .logins .tag.ok { background:var(--status-approved-bg); color:var(--status-approved-fg); }
        .logins .tag.warn { background:var(--status-pending-bg); color:var(--status-pending-fg); }
        .logins .tag.none { background:var(--status-neutral-bg); color:var(--status-neutral-fg); }
        .logins .bar { position:sticky; bottom:0; display:flex; flex-wrap:wrap; gap:8px; align-items:center; background:#fff; border-top:1px solid var(--border-subtle); padding:12px 0 0; margin-top:8px; }
        .logins .pwfield, .pwfield { display:inline-flex; gap:6px; align-items:center; }
        .logins .progress { flex-basis:100%; height:4px; border-radius:2px; background:linear-gradient(90deg,#c7d2fe 0 30%,#4f46e5 30% 60%,#c7d2fe 60%); background-size:200% 100%; animation:logins-slide 1s linear infinite; }
        @keyframes logins-slide { from { background-position:200% 0; } to { background-position:0 0; } }
        .logins .form-error, .modal-body .form-error { flex-basis:100%; color:#b42318; font-size:13px; }
      `}</style>
    </div>
  );
}

function ResetDialog({
  row,
  onClose,
  onDone,
}: {
  row: Row;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [pw, setPw] = useState(DEFAULT_PASSWORD);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Reset | null>(null);

  async function save() {
    const bad = passwordProblem(pw);
    if (bad) {
      setError(bad);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api<Reset>(`/api/v1/admin/logins/${row.employeeId}/reset`, {
        method: 'POST',
        body: JSON.stringify({ temporaryPassword: pw }),
      });
      setDone(r);
      toast(`Password reset for ${row.name}. They must change it at next sign-in.`);
      onDone();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not reset the password.';
      setError(msg);
      toast(msg, false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={done ? 'Password reset' : `Reset password for ${row.name}`}
      onClose={onClose}
      footer={
        done ? (
          <>
            <Button
              variant="primary"
              onClick={() => downloadBase64(done.workbookBase64, done.filename, XLSX_MIME)}
            >
              Download Excel
            </Button>
            <Button onClick={onClose}>Done</Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" aria-busy={busy} onClick={() => void save()}>
              {busy ? 'Resetting…' : 'Reset password'}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <>
          <p style={{ margin: '0 0 8px' }}>
            <strong>{row.name}</strong> signs in with{' '}
            <strong className="mono">{done.username}</strong> (or their employee ID) and the
            temporary password below. Any open sessions were signed out.
          </p>
          <p className="mono" style={{ margin: 0 }}>
            {pw}
          </p>
          <p className="muted small">
            Shown once. It is not stored anywhere you can look it up later.
          </p>
        </>
      ) : (
        <>
          <p style={{ margin: '0 0 10px', fontSize: 13.5 }}>
            This replaces their password, signs them out everywhere, and makes them choose a new one
            at next sign-in.
          </p>
          <label className="small" htmlFor="reset-pw" style={{ display: 'block', marginBottom: 4 }}>
            Temporary password
          </label>
          <PasswordField
            id="reset-pw"
            value={pw}
            onChange={(v) => {
              setError(null);
              setPw(v);
            }}
            show={show}
            onToggle={() => setShow(!show)}
          />
          {error ? (
            <div className="form-error" role="alert" style={{ marginTop: 8 }}>
              {error}
            </div>
          ) : null}
        </>
      )}
    </Dialog>
  );
}

function AssignDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const preview = useQuery({
    queryKey: ['employee-code-preview'],
    queryFn: () => api<Preview>('/api/v1/admin/employee-codes/preview'),
    gcTime: 0,
  });
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[] | null>(null);

  const items = preview.data?.items ?? [];
  const codeOf = (i: Preview['items'][number]) => codes[i.employeeId] ?? i.proposedCode;

  async function confirm() {
    const blank = items.find((i) => codeOf(i).trim().length < 2);
    if (blank) {
      setError(`Enter an employee ID for ${blank.name}.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ updated: number; usernameNotes: string[] }>(
        '/api/v1/admin/employee-codes/assign',
        {
          method: 'POST',
          body: JSON.stringify({
            items: items.map((i) => ({
              employeeId: i.employeeId,
              code: codeOf(i).trim(),
              expectedVersion: i.version,
            })),
          }),
        },
      );
      toast(`Assigned ${r.updated} employee ID${r.updated === 1 ? '' : 's'}.`);
      onDone();
      if (r.usernameNotes.length) setNotes(r.usernameNotes);
      else onClose();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Could not assign the IDs.';
      setError(`${msg} Nothing was changed.`);
      toast(`${msg} Nothing was changed.`, false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Assign employee IDs"
      width={560}
      onClose={onClose}
      footer={
        notes ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button
              variant="primary"
              aria-busy={busy}
              onClick={() =>
                items.length
                  ? void confirm()
                  : toast(
                      preview.isLoading ? 'Still preparing the list…' : 'Nothing to assign.',
                      false,
                    )
              }
            >
              {busy
                ? 'Assigning…'
                : `Assign ${items.length || ''} ID${items.length === 1 ? '' : 's'}`}
            </Button>
          </>
        )
      }
    >
      {notes ? (
        <>
          <p style={{ margin: '0 0 8px' }}>IDs assigned. About sign-in names:</p>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </>
      ) : preview.isLoading ? (
        <Skeleton rows={4} />
      ) : preview.isError ? (
        <ErrorState
          title="Could not prepare the IDs"
          body={preview.error instanceof Error ? preview.error.message : 'Try again.'}
          onRetry={() => void preview.refetch()}
        />
      ) : items.length === 0 ? (
        <p>Everyone already has a normal employee ID.</p>
      ) : (
        <>
          <p style={{ margin: '0 0 10px', fontSize: 13.5 }}>
            These people have no proper employee ID. The next IDs continue the company sequence;
            change any of them before you confirm.
          </p>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <tbody>
              {items.map((i) => (
                <tr key={i.employeeId}>
                  <td style={{ padding: '4px 8px 4px 0' }}>{i.name}</td>
                  <td>
                    <input
                      className="input"
                      aria-label={`Employee ID for ${i.name}`}
                      value={codeOf(i)}
                      onChange={(e) => {
                        setError(null);
                        setCodes({ ...codes, [i.employeeId]: e.target.value });
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {error ? (
            <div className="form-error" role="alert" style={{ marginTop: 8 }}>
              {error}
            </div>
          ) : null}
        </>
      )}
    </Dialog>
  );
}
