import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Clock, PlaneTakeoff } from 'lucide-react';
import { Button, EmptyState, ErrorState, Skeleton, StatusPill } from '@sns/ui';
import { api, ApiError, can, type Me } from '../api.js';
import { dayCount, daysLabel, formatRange, initials } from '../format.js';
import { HomeAttention } from './HomeAttention.js';

type HomeBalance = {
  id: string;
  name: string;
  code: string;
  left: string;
  total: string;
  eligibility: string;
  taken: string;
  pending: string;
  unlimited: boolean;
  note: string;
  pct: string;
  aria: string;
};

type HomeRequest = {
  id: string;
  type_name: string;
  start_date: string;
  end_date: string;
  total_half_days: number;
  lop_half_days?: number;
  status: string;
  employee_name?: string;
};

type AwayRow = {
  id: string;
  employeeId: string;
  name: string;
  department: string;
  startDate: string;
  endDate: string;
  approvedBy: string | null;
  pay: 'earned' | 'loss_of_pay' | 'mixed';
};

type HomeData = {
  employee: {
    name: string;
    code: string;
    department: string;
    manager: string | null;
    leaveGoesTo: string;
    year: string;
  } | null;
  period: { label: string } | null;
  balances: HomeBalance[];
  requests: HomeRequest[];
  monthly: {
    ym: string;
    label: string;
    earned: number;
    used: number;
    balance: number;
    lossOfPay?: number;
  }[];
  upcomingApproved: HomeRequest[];
  holidays: { date: string; name: string; kind: string }[];
  lossOfPay?: { approved: number; pending: number };
  permission?: { usedHours: number; limitHours: number };
  awayToday?: AwayRow[];
  awaySoon?: AwayRow[];
  probation: { title: string; body: string } | null;
};

function todayLocal(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function HomePage({ me }: { me: Me }) {
  if (can(me, 'leave.request.approve') || can(me, 'system.health.read')) {
    return <AdminHome me={me} />;
  }
  return <EmpHome me={me} />;
}

function EmpHome({ me }: { me: Me }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [permOpen, setPermOpen] = useState(false);
  const [permHours, setPermHours] = useState<1 | 2>(1);
  const [permDate, setPermDate] = useState(todayLocal);
  const [permReason, setPermReason] = useState('');
  const [permBusy, setPermBusy] = useState(false);
  const [permMsg, setPermMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const q = useQuery({
    queryKey: ['home'],
    queryFn: () => api<HomeData>('/api/v1/home'),
  });
  const approvals = useQuery({
    queryKey: ['home-approvals'],
    queryFn: () =>
      api<HomeRequest[]>('/api/v1/leave-requests?view=approvals&status=pending_approval'),
    enabled: me.approvesLeave,
  });

  if (q.isPending) return <Skeleton />;
  if (q.isError) {
    return (
      <ErrorState
        title="Could not load your overview"
        body="Check that the Leave OS server is running on the office computer, then try again."
        onRetry={() => void q.refetch()}
      />
    );
  }
  const data = q.data;
  if (!data.balances.length) {
    return (
      <EmptyState
        title="No leave types yet"
        body="Your balances appear here once HR has set up leave types and entitlement."
        action={
          <Button variant="primary" onClick={() => void navigate('/apply')}>
            Apply for leave
          </Button>
        }
      />
    );
  }
  const headline =
    data.balances.find((b) => b.code === 'AL') ??
    data.balances.find((b) => b.code === 'EL') ??
    data.balances[0]!;
  const pendingApprovals = approvals.data ?? [];
  const usedHours = data.permission?.usedHours ?? 0;
  const limitHours = data.permission?.limitHours ?? 2;
  const permPct = Math.min(100, Math.round((usedHours / Math.max(1, limitHours)) * 100));

  return (
    <div className="page">
      {data.employee ? (
        <section className="card emp-identity" aria-label="Your details">
          <div>
            <p className="kicker">Welcome</p>
            <h2 className="emp-hello">{data.employee.name}</h2>
          </div>
          <dl className="emp-meta">
            <div>
              <dt>Employee ID</dt>
              <dd className="mono">{data.employee.code}</dd>
            </div>
            <div>
              <dt>Department</dt>
              <dd>{data.employee.department}</dd>
            </div>
            <div>
              <dt>Reporting manager</dt>
              <dd>
                {data.employee.manager ?? 'Not assigned'}
                {!data.employee.manager ||
                !data.employee.leaveGoesTo.startsWith(data.employee.manager) ? (
                  <span className="emp-route">Your leave goes to {data.employee.leaveGoesTo}</span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt>Leave year</dt>
              <dd>{data.employee.year}</dd>
            </div>
          </dl>
        </section>
      ) : null}

      <section className="hero-balance" aria-label="Leave this year">
        <div className="hero-balance-top">
          <div className="hero-balance-main">
            <p className="kicker">{headline.name} · Available balance</p>
            <div className="hero-balance-figure">
              <span className="hero-balance-num">{headline.left}</span>
              <span className="hero-balance-sub">
                {headline.unlimited ? 'taken this year' : `of ${headline.total} earned`}
              </span>
            </div>
            {headline.unlimited ? null : (
              <div
                role="img"
                aria-label={headline.aria}
                className="bar"
                style={{ marginTop: 4, maxWidth: 320 }}
              >
                <span style={{ width: headline.pct }} />
              </div>
            )}
            <p className="note" style={{ margin: '2px 0 0' }}>
              Does not drop until leave is approved
            </p>
          </div>
          <Button variant="primary" onClick={() => void navigate('/apply')}>
            <PlaneTakeoff size={15} strokeWidth={1.85} aria-hidden />
            Apply for leave
          </Button>
        </div>

        <div className="hero-metrics-row">
          <div className="hero-metric">
            <span className="hero-metric-label">Yearly eligibility</span>
            <span className="hero-metric-val">{headline.eligibility}</span>
            <span className="hero-metric-note">Full year</span>
          </div>
          <div className="hero-metric">
            <span className="hero-metric-label">Earned</span>
            <span className="hero-metric-val">{headline.total}</span>
            <span className="hero-metric-note">Credited so far</span>
          </div>
          <div className="hero-metric">
            <span className="hero-metric-label">Used</span>
            <span className="hero-metric-val">{headline.taken}</span>
            <span className="hero-metric-note">Approved leave</span>
          </div>
          <div className="hero-metric">
            <span className="hero-metric-label">Pending</span>
            <span className="hero-metric-val">{headline.pending}</span>
            <span className="hero-metric-note">Awaiting decision</span>
          </div>
          <div className="hero-metric">
            <span className="hero-metric-label">Loss of pay</span>
            <span
              className="hero-metric-val"
              style={
                (data.lossOfPay?.approved ?? 0) > 0
                  ? { color: 'var(--status-rejected-fg)' }
                  : undefined
              }
            >
              {formatDays(data.lossOfPay?.approved ?? 0)}
            </span>
            <span className="hero-metric-note">
              {(data.lossOfPay?.pending ?? 0) > 0
                ? `${formatDays(data.lossOfPay?.pending ?? 0)} more pending`
                : 'Unpaid days'}
            </span>
          </div>
        </div>
      </section>

      {data.probation ? (
        <section className="banner banner-warn">
          <div>
            <strong>{data.probation.title}</strong>
            <p className="note" style={{ margin: '4px 0 0', color: 'inherit' }}>
              {data.probation.body}
            </p>
          </div>
        </section>
      ) : null}

      {me.approvesLeave ? (
        <section className="card card-flush" aria-label="Pending leave requests">
          <div className="card-head">
            <h2>Pending leave requests</h2>
            <Link to="/approvals">Open queue</Link>
          </div>
          {approvals.isPending ? (
            <p className="note" style={{ padding: 18 }}>
              Loading requests waiting for you…
            </p>
          ) : pendingApprovals.length === 0 ? (
            <p className="note" style={{ padding: 18 }}>
              Nothing waiting for your decision.
            </p>
          ) : (
            <ul className="pending-list">
              {pendingApprovals.slice(0, 6).map((r) => (
                <li key={r.id}>
                  <Link to={`/approvals/${r.id}`} className="pending-row">
                    <strong>
                      {r.employee_name ?? 'Employee'} · {r.type_name}
                    </strong>
                    <span className="note">
                      {formatRange(r.start_date, r.end_date)} · {dayCount(r.total_half_days)}
                    </span>
                    <StatusPill status={r.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {me.approvesLeave ||
      can(me, 'leave.request.read:company') ||
      can(me, 'team.availability.read:company') ||
      (data.awayToday?.length ?? 0) + (data.awaySoon?.length ?? 0) > 0 ? (
        <WhoIsAway today={data.awayToday ?? []} soon={data.awaySoon ?? []} />
      ) : null}

      <div className="split">
        <section className="card card-flush">
          <div className="card-head">
            <h2>My requests</h2>
            <Link to="/requests">See all</Link>
          </div>
          <RequestTable rows={data.requests} />
        </section>

        <div className="page-stack">
          <section className="card perm-card" aria-label="Permission this month">
            <div className="perm-card-head">
              <div>
                <h2 style={{ margin: '0 0 2px', fontSize: 15 }}>Permission this month</h2>
                <p className="note" style={{ margin: 0 }}>
                  {formatDays(usedHours)} of {limitHours} hours used · 1 or 2 hours on a working day
                </p>
              </div>
              <Button size="sm" onClick={() => setPermOpen((v) => !v)} aria-expanded={permOpen}>
                <Clock size={14} aria-hidden />
                {permOpen ? 'Hide' : 'Ask for permission'}
              </Button>
            </div>
            <div className="bar" style={{ marginTop: 2 }}>
              <span style={{ width: `${permPct}%` }} />
            </div>
            {permMsg ? (
              <div
                role="status"
                className={`alert-banner ${permMsg.ok ? 'is-success' : 'is-error'}`}
              >
                {permMsg.text}
              </div>
            ) : null}
            {permOpen ? (
              <form
                className="perm-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  setPermMsg(null);
                  setPermBusy(true);
                  void api<{ remainingHours: number }>('/api/v1/permissions', {
                    method: 'POST',
                    body: JSON.stringify({
                      onDate: permDate,
                      hours: permHours,
                      reason: permReason.trim(),
                    }),
                  })
                    .then(async (r) => {
                      setPermMsg({
                        ok: true,
                        text: `Submitted. ${r.remainingHours} hour(s) left this month.`,
                      });
                      setPermReason('');
                      setPermOpen(false);
                      await qc.invalidateQueries({ queryKey: ['home'] });
                    })
                    .catch((err: unknown) =>
                      setPermMsg({
                        ok: false,
                        text:
                          err instanceof ApiError ? err.message : 'Could not submit permission.',
                      }),
                    )
                    .finally(() => setPermBusy(false));
                }}
              >
                <div className="two">
                  <div className="field">
                    <label htmlFor="perm-date">Date</label>
                    <input
                      id="perm-date"
                      className="input"
                      type="date"
                      required
                      value={permDate}
                      onChange={(e) => setPermDate(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <span>Hours</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {([1, 2] as const).map((h) => (
                        <button
                          key={h}
                          type="button"
                          className={`segmented-btn${permHours === h ? ' is-active' : ''}`}
                          aria-pressed={permHours === h}
                          onClick={() => setPermHours(h)}
                          style={{ flex: 1 }}
                        >
                          {h} {h === 1 ? 'hour' : 'hours'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="perm-reason">Reason</label>
                  <input
                    id="perm-reason"
                    className="input"
                    required
                    minLength={3}
                    placeholder="Doctor visit, bank errand…"
                    value={permReason}
                    onChange={(e) => setPermReason(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button variant="primary" size="sm" type="submit" disabled={permBusy}>
                    {permBusy ? 'Submitting…' : 'Send permission request'}
                  </Button>
                  <Button size="sm" onClick={() => setPermOpen(false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            ) : null}
          </section>

          <section className="card">
            <h2 style={{ margin: '0 0 12px', fontSize: 14.5 }}>Upcoming approved leave</h2>
            {data.upcomingApproved.length === 0 ? (
              <p className="note" style={{ margin: 0 }}>
                No approved leave coming up.
              </p>
            ) : (
              <ul className="plain-list">
                {data.upcomingApproved.map((r) => (
                  <li key={r.id}>
                    <Link to={`/requests/${r.id}`}>
                      <strong>{r.type_name}</strong>
                      <span className="note">
                        {formatRange(r.start_date, r.end_date)} · {dayCount(r.total_half_days)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 12,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 14.5 }}>Government holidays</h2>
              <Link to="/calendar" style={{ fontSize: 12.5, fontWeight: 600 }}>
                Full calendar
              </Link>
            </div>
            {data.holidays.length === 0 ? (
              <p className="note" style={{ margin: 0 }}>
                None listed yet. HR adds them on the <Link to="/calendar">holiday calendar</Link>.
              </p>
            ) : (
              <ul className="plain-list">
                {data.holidays.map((h) => (
                  <li key={h.date} style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
                    <CalendarDays
                      size={14}
                      style={{ color: 'var(--text-tertiary)', flexShrink: 0 }}
                      aria-hidden
                    />
                    <div>
                      <strong>{h.name}</strong>
                      <span className="note" style={{ display: 'block', margin: 0 }}>
                        {formatRange(h.date, h.date)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {data.monthly.length ? (
        <section className="card card-flush">
          <div className="card-head">
            <h2>Leave summary</h2>
            <span className="note" style={{ margin: 0 }}>
              {headline.name} · month by month
            </span>
          </div>
          <div className="table-wrap">
            <table className="data">
              <caption className="sr-only">Monthly earned, used and closing balance</caption>
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Earned</th>
                  <th>Leave taken</th>
                  <th>Loss of pay</th>
                  <th>Balance</th>
                </tr>
              </thead>
              <tbody>
                {data.monthly.map((row) => (
                  <tr key={row.ym}>
                    <td>{row.label}</td>
                    <td className="mono">{formatDays(row.earned)}</td>
                    <td className="mono">{formatDays(row.used)}</td>
                    <td className="mono">{formatDays(row.lossOfPay ?? 0)}</td>
                    <td className="mono">{formatDays(row.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function formatDays(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function PayTag({ pay }: { pay: AwayRow['pay'] }) {
  if (pay === 'mixed') {
    return (
      <>
        <PayTag pay="earned" />
        <PayTag pay="loss_of_pay" />
      </>
    );
  }
  const lop = pay === 'loss_of_pay';
  return (
    <span
      style={{
        fontSize: 10.5,
        fontWeight: 650,
        letterSpacing: '0.04em',
        textTransform: 'uppercase',
        padding: '2px 7px',
        borderRadius: 'var(--radius-full)',
        background: lop ? 'var(--status-rejected-bg)' : 'var(--status-approved-bg)',
        color: lop ? 'var(--status-rejected-fg)' : 'var(--status-approved-fg)',
        border: `1px solid ${lop ? 'var(--status-rejected-border)' : 'var(--status-approved-border)'}`,
      }}
    >
      {lop ? 'Loss of pay' : 'Earned leave'}
    </span>
  );
}

function WhoIsAway({ today, soon }: { today: AwayRow[]; soon: AwayRow[] }) {
  function row(o: AwayRow) {
    return (
      <li
        key={o.id}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
          padding: '10px 0',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: 8,
            alignItems: 'baseline',
          }}
        >
          <strong>{o.name}</strong>
          <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <PayTag pay={o.pay} />
          </span>
        </div>
        <span className="note" style={{ margin: 0 }}>
          {formatRange(o.startDate, o.endDate)}
          {o.department ? ` · ${o.department}` : ''}
        </span>
        <span className="note" style={{ margin: 0 }}>
          {o.approvedBy ? `Approved by ${o.approvedBy}` : 'Approved'}
        </span>
      </li>
    );
  }
  return (
    <section className="card" aria-label="Who is out">
      <h2 style={{ margin: '0 0 4px', fontSize: 14.5 }}>Who is out</h2>
      <p className="note" style={{ margin: '0 0 12px' }}>
        Who is away today or over the next week, who signed it, and whether it is paid or loss of
        pay.
      </p>
      <h3 className="kicker" style={{ marginBottom: 4 }}>
        Today
      </h3>
      {today.length === 0 ? (
        <p className="note">Everyone is in today.</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{today.map(row)}</ul>
      )}
      <h3 className="kicker" style={{ margin: '14px 0 4px' }}>
        Next 7 days
      </h3>
      {soon.length === 0 ? (
        <p className="note" style={{ margin: 0 }}>
          Nobody else is booked.
        </p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{soon.map(row)}</ul>
      )}
    </section>
  );
}

function AdminHome({ me }: { me: Me }) {
  const q = useQuery({
    queryKey: ['dash'],
    queryFn: () =>
      api<{
        kpis: { label: string; value: string; delta: string; deltaColor: string }[];
        pendingRows: {
          id: string;
          employee_name: string;
          type_name: string;
          start_date: string;
          end_date: string;
          total_half_days: number;
          status: string;
        }[];
        deptStats: { name: string; days: string; pct: string; aria: string }[];
        outToday: AwayRow[];
        upcomingAway: AwayRow[];
      }>('/api/v1/dashboard'),
  });

  const homeQ = useQuery({
    queryKey: ['home'],
    queryFn: () => api<HomeData>('/api/v1/home'),
    enabled: Boolean(me.employeeId),
  });

  if (q.isPending) return <Skeleton />;
  if (q.isError) {
    return (
      <ErrorState
        title="Could not load the dashboard"
        body="The office computer may be off or the server may have stopped."
        onRetry={() => void q.refetch()}
      />
    );
  }
  const d = q.data;
  const myHeadline = homeQ.data?.balances?.[0];

  return (
    <div className="page">
      <HomeAttention pendingCount={d.pendingRows.length} />
      {myHeadline ? (
        <section className="emp-mini-bar" aria-label="My leave balance">
          <div className="emp-mini-stats">
            <span className="kicker">My leave</span>
            <span>
              Available: <strong>{myHeadline.left}</strong>
            </span>
            <span className="note" style={{ margin: 0 }}>
              Pending: <strong>{myHeadline.pending}</strong> · Used:{' '}
              <strong>{myHeadline.taken}</strong>
            </span>
          </div>
          <div className="emp-mini-links">
            <Link to="/requests">My requests</Link>
            <Link to="/apply">Apply</Link>
          </div>
        </section>
      ) : null}

      <section className="kpi-grid" aria-label="Key numbers">
        {d.kpis.map((k) => {
          const isPendingAlert =
            k.label.toLowerCase().includes('awaiting') && Number.parseFloat(k.value) > 0;
          return (
            <div key={k.label} className={`card${isPendingAlert ? ' kpi-card-pending' : ''}`}>
              <p className="muted">{k.label}</p>
              <p className="big">{k.value}</p>
              <p className="note" style={isPendingAlert ? { color: 'inherit' } : undefined}>
                {k.delta}
              </p>
            </div>
          );
        })}
      </section>

      <div className="split">
        <div className="card card-flush">
          <div className="card-head">
            <h2>Needs your decision</h2>
            <Link to="/approvals">Open queue</Link>
          </div>
          {d.pendingRows.length === 0 ? (
            <EmptyState
              title="All caught up"
              body="Nothing is waiting for your decision right now."
            />
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 8 }}>
              {d.pendingRows.map((r) => (
                <li key={r.id} style={{ margin: '2px 0' }}>
                  <Link
                    to={`/approvals/${r.id}`}
                    style={{
                      padding: 12,
                      display: 'flex',
                      gap: 12,
                      alignItems: 'center',
                      borderRadius: 9,
                      textDecoration: 'none',
                      color: 'inherit',
                      transition: 'background 0.12s ease',
                    }}
                    className="row-clickable"
                  >
                    <span
                      className="mark"
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: '50%',
                        background: 'var(--accent-subtle-bg)',
                        color: 'var(--accent-hover)',
                        fontSize: 11.5,
                      }}
                    >
                      {initials(r.employee_name)}
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {r.employee_name} · {r.type_name}
                      </strong>
                      <span className="note" style={{ display: 'block', margin: 0 }}>
                        {formatRange(r.start_date, r.end_date)} · {dayCount(r.total_half_days)}
                      </span>
                    </span>
                    <StatusPill status={r.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="page-stack">
          <div className="card">
            <h2 style={{ margin: '0 0 14px', fontSize: 14.5 }}>Leave by department</h2>
            {d.deptStats.length === 0 ? (
              <p className="note" style={{ margin: 0 }}>
                No leave recorded yet this year.
              </p>
            ) : (
              d.deptStats.map((s) => (
                <div key={s.name} style={{ marginBottom: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong>{s.name}</strong>
                    <span className="mono note" style={{ margin: 0 }}>
                      {s.days}d
                    </span>
                  </div>
                  <div role="img" aria-label={s.aria} className="bar" style={{ marginTop: 5 }}>
                    <span style={{ width: s.pct }} />
                  </div>
                </div>
              ))
            )}
          </div>
          <WhoIsAway today={d.outToday} soon={d.upcomingAway} />
        </div>
      </div>
    </div>
  );
}

function RequestTable({
  rows,
}: {
  rows: {
    id: string;
    type_name: string;
    start_date: string;
    end_date: string;
    total_half_days: number;
    lop_half_days?: number;
    status: string;
  }[];
}) {
  const navigate = useNavigate();
  if (!rows.length) {
    return (
      <EmptyState
        title="No requests yet"
        body="When you apply for leave, your requests and their approval status appear here."
        action={
          <Button variant="primary" size="sm" onClick={() => void navigate('/apply')}>
            Apply for leave
          </Button>
        }
      />
    );
  }
  return (
    <div className="table-wrap">
      <table className="data">
        <caption className="sr-only">Leave requests</caption>
        <thead>
          <tr>
            <th>Type</th>
            <th>Dates</th>
            <th>Days</th>
            <th>Paid</th>
            <th>LOP</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.id}
              className="row-clickable"
              tabIndex={0}
              role="button"
              aria-label={`View details for ${r.type_name} request`}
              onClick={() => void navigate(`/requests/${r.id}`)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  void navigate(`/requests/${r.id}`);
                }
              }}
            >
              <td>
                <strong>{r.type_name}</strong>
              </td>
              <td>{formatRange(r.start_date, r.end_date)}</td>
              <td className="mono">{daysLabel(r.total_half_days)}</td>
              <td className="mono">{daysLabel(r.total_half_days - (r.lop_half_days ?? 0))}</td>
              <td className="mono">{daysLabel(r.lop_half_days ?? 0)}</td>
              <td>
                <StatusPill status={r.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
