import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Download, Paperclip, Search, X } from 'lucide-react';
import { Button, EmptyState, ErrorState, Select, Skeleton, StatusPill } from '@sns/ui';
import { api, ApiError, can, type Me } from '../api.js';
import {
  dayCount,
  daysLabel,
  formatDate,
  formatDateTime,
  formatFileSize,
  formatRange,
  initials,
} from '../format.js';
import { AttentionDialog } from '../Attention.js';
import { daysWaiting, sortRequests, waitingLabel, type QueueSort } from '../queue-sort.js';
import { useToast } from '../toast.js';

type DayRow = {
  id: string;
  date: string;
  portion: 'full' | 'am' | 'pm';
  is_counted: number;
  skip_reason: string | null;
};

type TrailRow = {
  id: string;
  step_no: number;
  status: string;
  approver_employee_id?: string | null;
  approver_user_id?: string | null;
  approver_name?: string | null;
  email?: string | null;
  decided_at?: string | null;
  decision_note?: string | null;
};

type Row = {
  can_decide?: boolean;
  waiting_on?: string | null;
  id: string;
  employee_name: string;
  type_name: string;
  start_date: string;
  end_date: string;
  half_day_start?: 'full' | 'am' | 'pm' | null;
  half_day_end?: 'full' | 'am' | 'pm' | null;
  total_half_days: number;
  lop_half_days?: number;
  status: string;
  version: number;
  dept: string;
  reason: string;
  employee_id: string;
  was_self_approved: number;
  created_at?: string | null;
  submitted_at?: string | null;
};

type BalanceSummary = {
  id: string;
  name: string;
  code: string;
  left: string;
  total: string;
  taken: string;
  isCurrentType: boolean;
};

type PastRequestRow = {
  id: string;
  start_date: string;
  end_date: string;
  days_count: string;
  status: string;
  type_name: string;
  reason: string;
};

type LeaveHistory = {
  total_taken_days: string;
  requested_type_taken_days: string;
  requested_type_total_days: string;
  requested_type_remaining_days: string;
  projected_remaining_days: string;
  counts_as_earned_leave?: boolean;
  this_request_loss_of_pay_days?: string;
  balances: BalanceSummary[];
  past_requests: PastRequestRow[];
};

type DetailData = Row & {
  manager_name?: string | null;
  attachment_id?: string | null;
  attachment_name?: string | null;
  attachment_size?: number | null;
  attachment_mime_type?: string | null;
  submitted_at?: string | null;
  created_at?: string | null;
  decided_at?: string | null;
  canAct: boolean;
  trail: TrailRow[];
  days: DayRow[];
  leave_history?: LeaveHistory | null;
};

export function QueuePage({ me }: { me: Me }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [rejecting, setRejecting] = useState<Row | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [cancelling, setCancelling] = useState<DetailData | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [rejectError, setRejectError] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const base = useLocation().pathname.startsWith('/approvals') ? '/approvals' : '/requests';
  const mine = base === '/requests';
  const [sort, setSort] = useState<QueueSort | null>(null);
  // Approvers work oldest first; people looking at their own requests want the latest.
  const sortMode: QueueSort = sort ?? (mine ? 'newest' : 'oldest');

  const q = useQuery({
    queryKey: ['reqs', status, search, base],
    // Typing in search keeps the list on screen instead of flashing the skeleton.
    placeholderData: keepPreviousData,
    queryFn: () =>
      api<Row[]>(
        `/api/v1/leave-requests?view=${mine ? 'mine' : 'approvals'}&status=${status}&search=${encodeURIComponent(search)}`,
      ),
  });

  const detail = useQuery({
    queryKey: ['req', id],
    queryFn: () => api<DetailData>(`/api/v1/leave-requests/${id}`),
    enabled: Boolean(id),
  });

  const canDecideDetail = Boolean(q.data?.find((r) => r.id === id)?.can_decide);

  useEffect(() => {
    if (!id && !rejecting && !cancelling) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (cancelling) {
          setCancelling(null);
        } else if (rejecting) {
          setRejecting(null);
        } else if (id) {
          void navigate(base);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [id, rejecting, cancelling, navigate, base]);

  async function approve(row: { id: string; version: number }) {
    setActionError(null);
    setBusyId(row.id);
    try {
      await api(`/api/v1/leave-requests/${row.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ expectedVersion: row.version }),
      });
      await qc.invalidateQueries();
      toast('Approved. The employee has been told.');
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not approve this request.');
    } finally {
      setBusyId(null);
    }
  }

  async function reject() {
    if (!rejecting) return;
    if (rejectReason.trim().length < 3) {
      setRejectError('Write a reason of at least 3 characters. The employee will see it.');
      return;
    }
    setRejectError(null);
    setBusyId(rejecting.id);
    try {
      await api(`/api/v1/leave-requests/${rejecting.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({
          expectedVersion: rejecting.version,
          reason: rejectReason.trim(),
        }),
      });
      setRejecting(null);
      setRejectReason('');
      await qc.invalidateQueries();
      toast('Rejected. The employee has been told why.');
    } catch (err) {
      setRejectError(err instanceof ApiError ? err.message : 'Could not reject this request.');
    } finally {
      setBusyId(null);
    }
  }

  async function withdraw(row: { id: string; version: number }) {
    setActionError(null);
    setBusyId(row.id);
    try {
      await api(`/api/v1/leave-requests/${row.id}/withdraw`, {
        method: 'POST',
        body: JSON.stringify({ expectedVersion: row.version }),
      });
      await qc.invalidateQueries();
      toast('Request withdrawn.');
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not withdraw this request.');
    } finally {
      setBusyId(null);
    }
  }

  // The employee asks; HR or an administrator completes it. Paid days come back, loss of pay
  // days do not (there was nothing to give back).
  async function askToCancel(row: { id: string; version: number }) {
    setActionError(null);
    setBusyId(row.id);
    try {
      await api(`/api/v1/leave-requests/${row.id}/cancel-request`, {
        method: 'POST',
        body: JSON.stringify({ expectedVersion: row.version }),
      });
      await qc.invalidateQueries();
      toast('Cancellation asked for. HR will complete it.');
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Could not request cancellation for this leave.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function cancelLeave() {
    if (!cancelling) return;
    if (cancelReason.trim().length < 3) {
      setCancelError('Write a reason of at least 3 characters. It is kept in the audit log.');
      return;
    }
    setCancelError(null);
    setBusyId(cancelling.id);
    try {
      await api(`/api/v1/leave-requests/${cancelling.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ expectedVersion: cancelling.version, reason: cancelReason.trim() }),
      });
      setCancelling(null);
      setCancelReason('');
      await qc.invalidateQueries();
      toast('Leave cancelled. The paid days are back in the balance.');
    } catch (err) {
      setCancelError(err instanceof ApiError ? err.message : 'Could not cancel this leave.');
    } finally {
      setBusyId(null);
    }
  }

  if (q.isPending) return <Skeleton rows={6} />;
  if (q.isError) {
    return (
      <ErrorState
        title="Could not load requests"
        body="Retry when the server is reachable."
        onRetry={() => void q.refetch()}
      />
    );
  }

  const sorted = sortRequests(q.data, sortMode);
  const waiting = mine ? [] : sorted.filter((r) => r.can_decide);
  const groups =
    mine || !waiting.length
      ? [{ key: 'all', title: '', rows: sorted }]
      : [
          { key: 'waiting', title: 'Waiting on you', rows: waiting },
          ...(sorted.length > waiting.length
            ? [{ key: 'rest', title: 'Other requests', rows: sorted.filter((r) => !r.can_decide) }]
            : []),
        ];
  const oldestWait = waiting.length
    ? Math.max(...waiting.map((r) => daysWaiting(r.submitted_at || r.created_at) ?? 0))
    : null;

  return (
    <div className="page">
      {!mine && !id && waiting.length && status === 'all' && !search ? (
        <AttentionDialog
          storageKey="approvals"
          items={[
            {
              key: 'waiting',
              text: (
                <>
                  <strong>
                    {waiting.length} {waiting.length === 1 ? 'request is' : 'requests are'} waiting
                    for your decision.
                  </strong>{' '}
                  {oldestWait
                    ? `The oldest has waited ${oldestWait} day${oldestWait === 1 ? '' : 's'}.`
                    : ''}
                </>
              ),
              action: {
                label: 'Review the oldest',
                onClick: () => void navigate(`${base}/${sortRequests(waiting, 'oldest')[0]!.id}`),
              },
            },
          ]}
        />
      ) : null}
      {actionError ? (
        <div role="alert" className="alert-banner is-error">
          <AlertCircle size={16} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden />
          <span>{actionError}</span>
          <button
            type="button"
            className="alert-banner-close"
            aria-label="Dismiss error"
            onClick={() => setActionError(null)}
          >
            <X size={15} aria-hidden />
          </button>
        </div>
      ) : null}

      <div className="toolbar">
        <label className="sr-only" htmlFor="q-search">
          Search requests
        </label>
        <div className="search-field-wrap">
          <Search size={15} className="search-field-icon" aria-hidden />
          <input
            id="q-search"
            className="input"
            type="search"
            placeholder="Search person, type or reason"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {(
          [
            ['all', 'All'],
            ['pending_approval', 'Pending'],
            ['approved', 'Approved'],
            ['cancellation_requested', 'Cancellation asked'],
            ['cancelled', 'Cancelled'],
            ['rejected', 'Rejected'],
          ] as const
        ).map(([s, label]) => (
          <button
            key={s}
            type="button"
            className="chip"
            aria-pressed={status === s}
            onClick={() => setStatus(s)}
          >
            {label}
          </button>
        ))}
        <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="note" style={{ margin: 0 }}>
            {q.data.length} {q.data.length === 1 ? 'request' : 'requests'}
          </span>
          <Select
            size="sm"
            aria-label="Sort requests"
            value={sortMode}
            onChange={(v) => setSort(v as QueueSort)}
            options={[
              { value: 'oldest', label: 'Oldest sent first' },
              { value: 'newest', label: 'Newest sent first' },
              { value: 'start', label: 'Soonest leave first' },
            ]}
          />
        </span>
      </div>

      <div className="card card-flush">
        {!q.data?.length ? (
          <EmptyState
            title={
              search
                ? `No results for “${search}”`
                : status !== 'all'
                  ? 'Nothing with this status'
                  : mine
                    ? 'No requests yet'
                    : 'Nothing to decide'
            }
            body={
              search
                ? 'Clear the search to see everything you can access.'
                : mine
                  ? 'When you apply for leave, it appears here with its status.'
                  : 'When someone sends you leave to approve, it appears here and you get a notification.'
            }
            action={
              search ? (
                <Button onClick={() => setSearch('')}>Clear search</Button>
              ) : mine && status === 'all' ? (
                <Button variant="primary" onClick={() => void navigate('/apply')}>
                  Apply for leave
                </Button>
              ) : status !== 'all' ? (
                <Button onClick={() => setStatus('all')}>Show all requests</Button>
              ) : undefined
            }
          />
        ) : (
          groups.map((g) => (
            <div key={g.key} className="table-wrap">
              {g.title ? (
                <div className="queue-group">
                  <strong style={{ fontSize: 13.5 }}>
                    {g.title} ({g.rows.length})
                  </strong>
                  {g.key === 'waiting' ? (
                    <span className="note" style={{ margin: 0 }}>
                      Approve here, or open one to see the history first.
                    </span>
                  ) : null}
                </div>
              ) : null}
              <table className="data stack-mobile">
                <caption className="sr-only">{g.title || 'Leave requests'}</caption>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Type</th>
                    <th>Dates</th>
                    <th>Days</th>
                    <th>Status</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((r) => (
                    <tr
                      key={r.id}
                      className="row-clickable"
                      tabIndex={0}
                      role="button"
                      aria-label={`View details for ${r.employee_name} ${r.type_name}`}
                      onClick={() => void navigate(`${base}/${r.id}`)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          void navigate(`${base}/${r.id}`);
                        }
                      }}
                    >
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span
                            className="mark"
                            style={{
                              width: 28,
                              height: 28,
                              borderRadius: '50%',
                              background: 'var(--surface-selected)',
                              color: 'var(--accent-default)',
                              fontSize: 11,
                              fontWeight: 700,
                            }}
                          >
                            {initials(r.employee_name)}
                          </span>
                          <div>
                            <strong style={{ display: 'block', color: 'var(--text-primary)' }}>
                              {r.employee_name}
                            </strong>
                            <div className="note" style={{ margin: 0 }}>
                              {r.dept}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td data-label="Type">{r.type_name}</td>
                      <td data-label="Dates">
                        {formatRange(r.start_date, r.end_date)}
                        {r.status === 'pending_approval' ? (
                          <span className="age-tag" style={{ display: 'block' }}>
                            {waitingLabel(daysWaiting(r.submitted_at || r.created_at))}
                          </span>
                        ) : null}
                      </td>
                      <td data-label="Days" className="mono">
                        <div>{daysLabel(r.total_half_days)}</div>
                        {r.lop_half_days && r.lop_half_days > 0 ? (
                          <span className="lop-tag">{daysLabel(r.lop_half_days)} LOP</span>
                        ) : null}
                      </td>
                      <td data-label="Status">
                        <StatusPill status={r.status} />
                        {r.waiting_on ? (
                          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                            Waiting for {r.waiting_on}
                          </div>
                        ) : null}
                        {r.was_self_approved ? (
                          <div className="note" style={{ margin: '4px 0 0' }}>
                            Self-approved
                          </div>
                        ) : null}
                      </td>
                      <td
                        className="cell-actions"
                        style={{ textAlign: 'right', whiteSpace: 'nowrap' }}
                      >
                        {r.can_decide ? (
                          <>
                            <Button
                              variant="success"
                              size="sm"
                              disabled={busyId === r.id}
                              aria-label={`Approve ${r.employee_name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                void approve(r);
                              }}
                              style={{ marginRight: 6 }}
                            >
                              {busyId === r.id ? 'Saving…' : 'Approve'}
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={busyId === r.id}
                              aria-label={`Reject ${r.employee_name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setRejecting(r);
                                setRejectReason('');
                                setRejectError(null);
                              }}
                            >
                              Reject
                            </Button>
                          </>
                        ) : null}
                        {mine && r.status === 'pending_approval' ? (
                          <Button
                            size="sm"
                            disabled={busyId === r.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              void withdraw(r);
                            }}
                          >
                            {busyId === r.id ? 'Withdrawing…' : 'Withdraw'}
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))
        )}
      </div>

      {id ? (
        <div className="floating-window-overlay">
          <button
            type="button"
            className="floating-window-scrim"
            aria-label="Close request details"
            onClick={() => void navigate(base)}
          />
          <div
            className="floating-window-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="req-title"
          >
            {detail.isPending ? (
              <Skeleton rows={7} />
            ) : detail.isError || !detail.data ? (
              <ErrorState
                title="Could not load request preview"
                body="The request may have been removed or you may not have permission to view it."
                onRetry={() => void detail.refetch()}
              />
            ) : (
              <>
                <div className="drawer-header">
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    <span
                      className="mark"
                      style={{
                        width: 42,
                        height: 42,
                        borderRadius: '50%',
                        background: 'var(--surface-selected)',
                        color: 'var(--accent-default)',
                        fontSize: 15,
                        fontWeight: 700,
                      }}
                    >
                      {initials(detail.data.employee_name)}
                    </span>
                    <div>
                      <h2
                        id="req-title"
                        style={{
                          margin: 0,
                          fontSize: 17,
                          fontWeight: 600,
                          color: 'var(--text-primary)',
                        }}
                      >
                        {detail.data.employee_name}
                      </h2>
                      <p className="note" style={{ margin: '2px 0 0' }}>
                        {detail.data.dept}
                        {detail.data.manager_name
                          ? ` · Reports to ${detail.data.manager_name}`
                          : ''}
                      </p>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <StatusPill status={detail.data.status} />
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 32, height: 32, borderRadius: 6 }}
                      aria-label="Close preview"
                      onClick={() => void navigate(base)}
                    >
                      <X size={16} aria-hidden strokeWidth={2} />
                    </button>
                  </div>
                </div>

                {detail.data.was_self_approved ? (
                  <div className="banner banner-warn">
                    <p style={{ margin: 0, fontSize: 13 }}>
                      <strong>Self-approval record:</strong> This request was self-approved by an
                      administrator.
                    </p>
                  </div>
                ) : null}

                <div className="drawer-top-grid">
                  <div className="drawer-section">
                    <p className="drawer-section-title">Request Summary</p>
                    <dl className="drawer-key-val">
                      <dt>Leave Type</dt>
                      <dd>{detail.data.type_name}</dd>

                      <dt>Date Range</dt>
                      <dd>{formatRange(detail.data.start_date, detail.data.end_date)}</dd>

                      <dt>Working Days</dt>
                      <dd className="mono">{dayCount(detail.data.total_half_days)} counted</dd>

                      <dt>Paid Days</dt>
                      <dd className="mono">
                        {dayCount(detail.data.total_half_days - (detail.data.lop_half_days ?? 0))}
                      </dd>

                      <dt>Loss of Pay</dt>
                      <dd
                        className="mono"
                        style={{
                          color:
                            (detail.data.lop_half_days ?? 0) > 0
                              ? 'var(--status-rejected-fg)'
                              : undefined,
                          fontWeight: (detail.data.lop_half_days ?? 0) > 0 ? 650 : undefined,
                        }}
                      >
                        {(detail.data.lop_half_days ?? 0) > 0
                          ? `${dayCount(detail.data.lop_half_days ?? 0)} (unpaid)`
                          : 'None'}
                      </dd>

                      <dt>Filed on</dt>
                      <dd>{formatDateTime(detail.data.submitted_at || detail.data.created_at)}</dd>

                      {detail.data.decided_at ? (
                        <>
                          <dt>Decided on</dt>
                          <dd>{formatDateTime(detail.data.decided_at)}</dd>
                        </>
                      ) : null}
                    </dl>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div className="drawer-section">
                      <p className="drawer-section-title">Reason for Leave</p>
                      <div
                        style={{
                          background: 'var(--surface-raised)',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-md)',
                          padding: '14px 16px',
                          minHeight: 88,
                        }}
                      >
                        <p
                          style={{
                            margin: 0,
                            fontSize: 13.5,
                            lineHeight: 1.55,
                            whiteSpace: 'pre-wrap',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {detail.data.reason || 'No reason provided.'}
                        </p>
                      </div>
                    </div>

                    {detail.data.attachment_id ? (
                      <div className="drawer-section">
                        <p className="drawer-section-title">Supporting Document</p>
                        <a
                          href={`/api/v1/attachments/${detail.data.attachment_id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="attachment-card"
                          download
                        >
                          <Paperclip
                            size={18}
                            strokeWidth={1.75}
                            color="var(--accent-default)"
                            aria-hidden
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <strong
                              style={{
                                display: 'block',
                                fontSize: 13,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {detail.data.attachment_name || 'Attached document'}
                            </strong>
                            {detail.data.attachment_size ? (
                              <span className="note" style={{ margin: 0 }}>
                                {formatFileSize(detail.data.attachment_size)}
                              </span>
                            ) : null}
                          </div>
                          <Download size={16} strokeWidth={1.75} aria-hidden />
                        </a>
                      </div>
                    ) : null}
                  </div>
                </div>

                {detail.data.leave_history ? (
                  <div className="drawer-section">
                    <p className="drawer-section-title">Employee Leave History & Balance Context</p>
                    <div className="leave-history-panel">
                      <div className="history-stats-grid">
                        <div className="history-stat-card">
                          <span className="history-stat-label">Earned leave taken</span>
                          <span className="history-stat-val">
                            {detail.data.leave_history.total_taken_days} days
                          </span>
                          <span className="history-stat-sub">Approved this leave year</span>
                        </div>
                        <div className="history-stat-card highlight">
                          <span className="history-stat-label">Loss of pay</span>
                          <span className="history-stat-val">
                            {detail.data.leave_history.requested_type_taken_days} days
                          </span>
                          <span className="history-stat-sub">
                            Approved days not covered by earned leave
                          </span>
                        </div>
                        <div className="history-stat-card">
                          <span className="history-stat-label">Earned leave left</span>
                          <span className="history-stat-val">
                            {detail.data.leave_history.requested_type_remaining_days} days
                          </span>
                          <span className="history-stat-sub">
                            {detail.data.leave_history.counts_as_earned_leave === false
                              ? 'This request is not earned leave, so the balance stays the same.'
                              : Number(detail.data.leave_history.this_request_loss_of_pay_days) > 0
                                ? `${detail.data.leave_history.projected_remaining_days} days after this request, ${detail.data.leave_history.this_request_loss_of_pay_days} days loss of pay`
                                : `${detail.data.leave_history.projected_remaining_days} days after this request`}
                          </span>
                        </div>
                      </div>

                      {detail.data.leave_history.past_requests &&
                      detail.data.leave_history.past_requests.length > 0 ? (
                        <div>
                          <span
                            className="history-stat-label"
                            style={{ display: 'block', marginBottom: 8 }}
                          >
                            Earlier earned leave ({detail.data.leave_history.past_requests.length})
                          </span>
                          <table className="past-requests-table">
                            <thead>
                              <tr>
                                <th>Date Range</th>
                                <th>Type</th>
                                <th>Days</th>
                                <th>Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {detail.data.leave_history.past_requests.map((pr) => (
                                <tr key={pr.id}>
                                  <td>
                                    <strong>{formatRange(pr.start_date, pr.end_date)}</strong>
                                  </td>
                                  <td>{pr.type_name}</td>
                                  <td className="mono">{pr.days_count}d</td>
                                  <td>
                                    <StatusPill status={pr.status} />
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p className="note" style={{ margin: 0, fontStyle: 'italic' }}>
                          No earlier earned leave.
                        </p>
                      )}
                    </div>
                  </div>
                ) : null}

                {detail.data.days && detail.data.days.length > 0 ? (
                  <div className="drawer-section">
                    <p className="drawer-section-title">
                      Schedule Breakdown ({detail.data.days.length}{' '}
                      {detail.data.days.length === 1 ? 'day' : 'days'})
                    </p>
                    <ul className="day-breakdown-list">
                      {detail.data.days.map((d) => (
                        <li key={d.id || d.date} className="day-item">
                          <div>
                            <strong>{formatDate(d.date)}</strong>
                            {d.skip_reason ? (
                              <span
                                className="note"
                                style={{
                                  display: 'block',
                                  margin: '2px 0 0',
                                  color: 'var(--text-tertiary)',
                                }}
                              >
                                {d.skip_reason}
                              </span>
                            ) : null}
                          </div>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <span className="day-badge">
                              {d.portion === 'full' ? 'Full day' : d.portion.toUpperCase()}
                            </span>
                            <span
                              style={{
                                fontSize: 12,
                                fontWeight: 600,
                                color: d.is_counted
                                  ? 'var(--status-approved-fg)'
                                  : 'var(--text-muted)',
                              }}
                            >
                              {d.is_counted ? 'Counted' : 'Skipped'}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="drawer-section">
                  <p className="drawer-section-title">Approval Workflow & Trail</p>
                  <div className="trail-timeline">
                    <div className="trail-step">
                      <span className="trail-dot is-submitted" aria-hidden />
                      <div>
                        <strong style={{ fontSize: 13.5, display: 'block' }}>
                          Filed by {detail.data.employee_name}
                        </strong>
                        <span className="note" style={{ margin: '2px 0 0', display: 'block' }}>
                          {formatDateTime(detail.data.submitted_at || detail.data.created_at)}
                        </span>
                      </div>
                    </div>

                    {(detail.data.trail ?? []).map((t, idx) => {
                      const isApproved = t.status === 'approved';
                      const isRejected = t.status === 'rejected';
                      const isPending = t.status === 'pending';
                      const dotClass = isApproved
                        ? 'is-approved'
                        : isRejected
                          ? 'is-rejected'
                          : isPending
                            ? 'is-pending'
                            : '';
                      return (
                        <div key={t.id || idx} className="trail-step">
                          <span className={`trail-dot ${dotClass}`} aria-hidden />
                          <div>
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'baseline',
                              }}
                            >
                              <strong style={{ fontSize: 13.5 }}>
                                {t.approver_name || t.email || `Review Step ${t.step_no}`}
                              </strong>
                              <StatusPill status={t.status} />
                            </div>
                            {t.decided_at ? (
                              <span
                                className="note"
                                style={{ margin: '2px 0 0', display: 'block' }}
                              >
                                Decided {formatDateTime(t.decided_at)}
                              </span>
                            ) : (
                              <span
                                className="note"
                                style={{ margin: '2px 0 0', display: 'block' }}
                              >
                                Awaiting review
                              </span>
                            )}
                            {t.decision_note ? (
                              <div
                                style={{
                                  marginTop: 6,
                                  padding: '8px 10px',
                                  background: isRejected
                                    ? 'var(--status-rejected-bg)'
                                    : 'var(--surface-raised)',
                                  borderRadius: 6,
                                  fontSize: 12.5,
                                  color: isRejected
                                    ? 'var(--status-rejected-fg)'
                                    : 'var(--text-primary)',
                                }}
                              >
                                <em>Note: {t.decision_note}</em>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {detail.data.status === 'pending_approval' && can(me, 'approval.routing.manage') ? (
                  <ReassignBox requestId={detail.data.id} />
                ) : null}

                <div className="drawer-actions">
                  {canDecideDetail && detail.data.status === 'pending_approval' ? (
                    <>
                      <Button
                        variant="success"
                        style={{ flex: 1 }}
                        disabled={busyId === detail.data.id}
                        onClick={() => void approve(detail.data!)}
                      >
                        {busyId === detail.data.id ? 'Approving…' : 'Approve request'}
                      </Button>
                      <Button
                        variant="danger"
                        style={{ flex: 1 }}
                        disabled={busyId === detail.data.id}
                        onClick={() => {
                          setRejecting(detail.data!);
                          setRejectReason('');
                          setRejectError(null);
                        }}
                      >
                        Reject request
                      </Button>
                    </>
                  ) : null}

                  {mine && detail.data.status === 'pending_approval' ? (
                    <Button
                      style={{ flex: 1 }}
                      disabled={busyId === detail.data.id}
                      onClick={() => void withdraw(detail.data!)}
                    >
                      {busyId === detail.data.id ? 'Withdrawing…' : 'Withdraw request'}
                    </Button>
                  ) : null}

                  {mine && detail.data.status === 'approved' ? (
                    <Button
                      style={{ flex: 1 }}
                      disabled={busyId === detail.data.id}
                      onClick={() => void askToCancel(detail.data!)}
                    >
                      {busyId === detail.data.id ? 'Sending…' : 'Ask to cancel this leave'}
                    </Button>
                  ) : null}

                  {can(me, 'leave.request.cancel') &&
                  (detail.data.status === 'approved' ||
                    detail.data.status === 'cancellation_requested') ? (
                    <Button
                      variant="danger"
                      style={{ flex: 1 }}
                      disabled={busyId === detail.data.id}
                      onClick={() => {
                        setCancelling(detail.data!);
                        setCancelReason('');
                        setCancelError(null);
                      }}
                    >
                      Cancel this leave
                    </Button>
                  ) : null}

                  <Button onClick={() => void navigate(base)}>Close</Button>
                </div>
                {detail.data.status === 'cancellation_requested' ? (
                  <p className="note" role="status">
                    {mine
                      ? 'You asked to cancel this leave. HR will complete it and you will be notified.'
                      : 'The employee asked to cancel this leave.'}
                  </p>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}

      {cancelling ? (
        <div className="floating-window-overlay">
          <button
            type="button"
            className="floating-window-scrim"
            aria-label="Keep the leave"
            onClick={() => setCancelling(null)}
          />
          <div
            className="floating-window-card floating-window-card-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-title"
          >
            <h2 id="cancel-title" style={{ margin: 0, fontSize: 18 }}>
              Cancel {cancelling.employee_name}’s approved leave
            </h2>
            <p className="note">
              The paid days go back to their balance. Loss of pay days are simply no longer unpaid.
              The employee is told in the app, and the reason is kept in the audit log.
            </p>
            <div className="field">
              <label htmlFor="cancel-reason">Reason</label>
              <textarea
                id="cancel-reason"
                className="textarea"
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                required
                minLength={3}
              />
            </div>
            {cancelError ? (
              <p role="alert" className="form-error">
                {cancelError}
              </p>
            ) : null}
            <div className="toolbar">
              <Button
                variant="danger"
                onClick={() => void cancelLeave()}
                disabled={busyId === cancelling.id}
              >
                {busyId === cancelling.id ? 'Cancelling…' : 'Cancel leave'}
              </Button>
              <Button onClick={() => setCancelling(null)}>Keep the leave</Button>
            </div>
          </div>
        </div>
      ) : null}

      {rejecting ? (
        <div className="floating-window-overlay">
          <button
            type="button"
            className="floating-window-scrim"
            aria-label="Cancel rejection"
            onClick={() => setRejecting(null)}
          />
          <div
            className="floating-window-card floating-window-card-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rej-title"
          >
            <h2 id="rej-title" style={{ margin: 0, fontSize: 18 }}>
              Reject {rejecting.employee_name}’s request
            </h2>
            <p className="note">
              A reason is required. It is stored on the request and in the audit log.
            </p>
            <div className="field">
              <label htmlFor="rej-reason">Reason</label>
              <textarea
                id="rej-reason"
                className="textarea"
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                required
                minLength={3}
                placeholder="Explain why this request is being rejected..."
              />
            </div>
            {rejectError ? (
              <p role="alert" className="form-error">
                {rejectError}
              </p>
            ) : null}
            <div className="toolbar">
              <Button
                variant="danger"
                onClick={() => void reject()}
                disabled={busyId === rejecting.id}
              >
                {busyId === rejecting.id ? 'Rejecting…' : 'Reject request'}
              </Button>
              <Button onClick={() => setRejecting(null)}>Keep pending</Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Administrator only: send a request that is stuck — the approver is away or has left —
 * to someone else. The new approver is notified; the change is on the request's trail.
 */
function ReassignBox({ requestId }: { requestId: string }) {
  const qc = useQueryClient();
  const [to, setTo] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const people = useQuery({
    queryKey: ['approval-candidates'],
    queryFn: () =>
      api<{ candidates: { id: string; name: string }[] }>('/api/v1/admin/approval-map'),
  });
  async function send() {
    setMsg(null);
    if (!to) {
      setMsg({ ok: false, text: 'Choose who should approve it instead.' });
      return;
    }
    try {
      const r = await api<{ message?: string }>(`/api/v1/leave-requests/${requestId}/reassign`, {
        method: 'POST',
        body: JSON.stringify({ approverEmployeeId: to }),
      });
      setMsg({ ok: true, text: r?.message ?? 'Sent to the new approver.' });
      setTo('');
      await qc.invalidateQueries();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Could not reassign.' });
    }
  }
  return (
    <div className="reassign-box">
      <p className="kicker" style={{ margin: 0 }}>
        Stuck? Send it to someone else
      </p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Select
          size="sm"
          aria-label="New approver"
          placeholder="Choose an approver"
          value={to}
          onChange={setTo}
          options={(people.data?.candidates ?? []).map((c) => ({ value: c.id, label: c.name }))}
        />
        <Button size="sm" onClick={() => void send()}>
          Reassign
        </Button>
      </div>
      {msg ? (
        <p role="status" className={msg.ok ? 'form-ok' : 'form-error'} style={{ margin: 0 }}>
          {msg.text}
        </p>
      ) : null}
    </div>
  );
}
