import { useMemo, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Info, Paperclip, X } from 'lucide-react';
import { splitLeaveDays } from '@sns/contracts';
import { Button, Select } from '@sns/ui';
import { dayCount, daysLabel, formatRange } from '../format.js';
import { api, ApiError, can, type Me } from '../api.js';
import { applyErrors } from '../apply-form.js';
import { AttentionDialog, type AttentionItem } from '../Attention.js';
import { Dialog } from '../Dialog.js';
import { useToast } from '../toast.js';

/** What the server says when routing cannot find anyone (see describeRouteFor). */
const NO_APPROVER = 'No approver available yet';

function isoOffset(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function nextWorkingIso(weekendDays: number[]): string {
  const set = new Set(weekendDays.length ? weekendDays : [0, 6]);
  for (let offset = 1; offset <= 14; offset++) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    if (!set.has(d.getDay())) {
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${d.getFullYear()}-${m}-${day}`;
    }
  }
  return isoOffset(1);
}

export function ApplyPage({ me }: { me: Me }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const types = useQuery({
    queryKey: ['types'],
    queryFn: () => api<{ id: string; name: string; code: string }[]>('/api/v1/leave-types'),
  });
  const [startDate, setFrom] = useState('');
  const [endDate, setTo] = useState('');
  const [duration, setDur] = useState<'full' | 'am' | 'pm'>('full');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Field messages appear after the first send attempt, not while someone is still typing.
  const [showErrors, setShowErrors] = useState(false);
  const [sent, setSent] = useState<{ range: string; days: string; approver: string } | null>(null);
  const toast = useToast();
  // The loss-of-pay amount the tick box was given for. Consent to 2.5 unpaid days is not
  // consent to 7.5, so changing the dates or duration clears the tick.
  const [confirmedLopHalfDays, setConfirmedLop] = useState<number | null>(null);
  const [fileId, setFileId] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // One leave type exists: Annual Leave.
  const typeId = types.data?.[0]?.id ?? '';

  const canApplyForOthers = Boolean(
    me.permissions.some(
      (p) => p.startsWith('leave.request.create:') && p !== 'leave.request.create:self',
    ) ||
    me.roles.includes('manager') ||
    me.roles.includes('hr_officer') ||
    me.roles.includes('admin'),
  );

  const [applyMode, setApplyMode] = useState<'myself' | 'other'>('myself');
  const [targetEmployeeId, setTargetEmployeeId] = useState<string>('');

  const homeQ = useQuery({
    queryKey: ['home'],
    queryFn: () =>
      api<{
        employee: { leaveGoesTo: string } | null;
        balances: { left: string }[];
      }>('/api/v1/home'),
    enabled: applyMode === 'myself' && Boolean(me.employeeId),
  });

  const employeesQ = useQuery({
    queryKey: ['employees-for-apply'],
    queryFn: () =>
      api<
        {
          id: string;
          first_name: string;
          last_name: string;
          employee_code: string;
          department_name?: string;
          team_name?: string;
          status?: string;
        }[]
      >('/api/v1/employees'),
    enabled: canApplyForOthers,
  });

  const otherEmployees = useMemo(() => {
    return (employeesQ.data ?? [])
      .filter((e) => e.status !== 'exited' && e.id !== me.employeeId)
      .map((e) => ({
        value: e.id,
        label: `${e.first_name} ${e.last_name}${e.employee_code ? ` (${e.employee_code})` : ''} — ${e.team_name || e.department_name || 'Staff'}`,
      }));
  }, [employeesQ.data, me.employeeId]);

  const activeEmployeeId = applyMode === 'other' ? targetEmployeeId : undefined;

  const previewQ = useMemo(() => {
    if (!typeId || !startDate || !endDate) return '';
    const p = new URLSearchParams({ leaveTypeId: typeId, startDate, endDate });
    if (duration !== 'full') p.set('halfDayStart', duration);
    if (activeEmployeeId) p.set('employeeId', activeEmployeeId);
    return `/api/v1/leave/preview?${p.toString()}`;
  }, [typeId, startDate, endDate, duration, activeEmployeeId]);

  const preview = useQuery({
    queryKey: ['preview', previewQ],
    queryFn: () =>
      api<{
        workingDays: string;
        countedHalfDays: number;
        availableHalfDays: number;
        skipped: string;
        ownOverlap: boolean;
        overlaps: { name: string; when: string }[];
        approver: string;
      }>(previewQ),
    enabled: Boolean(previewQ),
    retry: false,
  });

  // The same calculation the server stores, so what is shown is what is recorded.
  const split = preview.data
    ? splitLeaveDays({
        availableHalfDays: preview.data.availableHalfDays,
        requestedHalfDays: preview.data.countedHalfDays,
      })
    : null;

  const hasLop = Boolean(split && split.lopHalfDays > 0);
  const confirmLop = hasLop && confirmedLopHalfDays === split?.lopHalfDays;

  function pickPreset(iso: string) {
    setFrom(iso);
    setTo(iso);
    setError(null);
  }

  function handleFromChange(val: string) {
    setFrom(val);
    if (val && (!endDate || endDate < val)) {
      setTo(val);
    }
  }

  const fieldErrors = applyErrors({
    startDate,
    endDate,
    reason,
    employeeChosen: applyMode === 'myself' || Boolean(targetEmployeeId),
  });
  const showField = (k: keyof typeof fieldErrors) => (showErrors ? fieldErrors[k] : undefined);

  // Every reason the request cannot go yet, so the button explains itself instead of
  // sitting there greyed out.
  function blocker(): string | null {
    if (Object.keys(fieldErrors).length) return 'Fill in the highlighted fields first.';
    if (uploading) return 'Wait for the attachment to finish uploading.';
    if (preview.isError) return 'These dates cannot be used. See the message in the summary.';
    if (preview.data?.ownOverlap)
      return 'These dates overlap a leave request you already have. Change the dates.';
    if (hasLop && !confirmLop) return 'Tick the loss of pay box to confirm the unpaid days.';
    return null;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setShowErrors(true);
    // The reason is shown live under the button (see `message`) and clears once fixed.
    if (blocker()) {
      return;
    }
    setSubmitting(true);
    try {
      await api('/api/v1/leave-requests', {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({
          leaveTypeId: typeId,
          confirmLossOfPay: confirmLop || undefined,
          startDate,
          endDate,
          halfDayStart: duration === 'full' ? null : duration,
          reason,
          attachmentId: fileId,
          employeeId: activeEmployeeId || undefined,
        }),
      });
      await qc.invalidateQueries();
      setSent({
        range: formatRange(startDate, endDate),
        days: preview.data?.workingDays ?? '',
        approver:
          preview.data?.approver ??
          (applyMode === 'myself' ? homeQ.data?.employee?.leaveGoesTo : undefined) ??
          'Your approver',
      });
      setShowErrors(false);
      toast('Leave request sent.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not submit.');
    } finally {
      setSubmitting(false);
    }
  }

  async function onFile(f: File | null) {
    if (!f) return;
    setUploading(true);
    setUploadError(null);
    try {
      const fd = new FormData();
      fd.append('file', f);
      const res = await api<{ id: string }>('/api/v1/attachments', { method: 'POST', body: fd });
      setFileId(res.id);
      setFileName(f.name);
    } catch (err) {
      setUploadError(err instanceof ApiError ? err.message : 'Could not upload attachment.');
    } finally {
      setUploading(false);
    }
  }

  const todayIso = isoOffset(0);
  const tomorrowIso = isoOffset(1);
  const nextWorkIso = nextWorkingIso(me.weekendDays ?? [0, 6]);
  const fallbackBalance = applyMode === 'myself' ? homeQ.data?.balances?.[0]?.left : undefined;
  const fallbackApprover = applyMode === 'myself' ? homeQ.data?.employee?.leaveGoesTo : undefined;

  const message = error ?? (showErrors && !submitting ? blocker() : null);
  const canSetRules = can(me, 'leave.policy.manage');
  const canRoute = can(me, 'approval.routing.manage');
  const attention: AttentionItem[] = [];
  if (applyMode === 'myself' && homeQ.data) {
    if (homeQ.data.balances.length === 0) {
      attention.push({
        key: 'balance',
        text: canSetRules
          ? 'No leave balance is set up for you yet, so every day would be loss of pay. Set up the leave rules first.'
          : 'No leave balance is set up for you yet, so every day would be loss of pay. Ask HR to set up your leave.',
        ...(canSetRules ? { action: { label: 'Open leave rules', to: '/settings' } } : {}),
      });
    }
    if (homeQ.data.employee?.leaveGoesTo === NO_APPROVER) {
      attention.push({
        key: 'approver',
        text: canRoute
          ? 'Nobody can approve your leave yet. Set a reporting manager first.'
          : 'Nobody can approve your leave yet. Ask HR to set your reporting manager.',
        ...(canRoute ? { action: { label: 'Set reporting managers', to: '/admin/routing' } } : {}),
      });
    }
  }

  function startAgain() {
    setSent(null);
    setShowErrors(false);
    setFrom('');
    setTo('');
    setReason('');
    setDur('full');
    setFileId(null);
    setFileName(null);
    setConfirmedLop(null);
  }

  return (
    <section className="apply-grid">
      <AttentionDialog storageKey="apply" items={attention} />
      {sent ? (
        <Dialog
          title="Request sent"
          onClose={() => void nav('/requests')}
          footer={
            <>
              <Button onClick={startAgain}>Apply for more leave</Button>
              <Button variant="primary" data-autofocus onClick={() => void nav('/requests')}>
                See my requests
              </Button>
            </>
          }
        >
          <p style={{ marginTop: 0 }}>
            <strong>{sent.range}</strong>
            {sent.days ? ` · ${sent.days} working day${sent.days === '1' ? '' : 's'}` : ''}
          </p>
          <p className="kicker" style={{ marginBottom: 8 }}>
            What happens next
          </p>
          <ol className="next-steps">
            <li>{sent.approver} is told in the app and decides.</li>
            <li>You get a notification when it is approved or rejected.</li>
            <li>Until then you can withdraw it from My requests.</li>
          </ol>
        </Dialog>
      ) : null}
      <form noValidate onSubmit={(e) => void onSubmit(e)} className="card form">
        {applyMode === 'myself' && homeQ.data?.balances?.[0] ? (
          <div className="balance-strip" aria-label="Your leave balance">
            <span>
              <strong>{homeQ.data.balances[0].left}</strong>{' '}
              {homeQ.data.balances[0].left === '1' ? 'day' : 'days'} of leave left
            </span>
            {homeQ.data.employee?.leaveGoesTo ? (
              <span className="note" style={{ margin: 0 }}>
                Approver: {homeQ.data.employee.leaveGoesTo}
              </span>
            ) : null}
          </div>
        ) : null}

        {canApplyForOthers ? (
          <div className="field">
            <span style={{ fontWeight: 600 }}>Applying for</span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button
                variant={applyMode === 'myself' ? 'primary' : 'secondary'}
                size="sm"
                type="button"
                onClick={() => {
                  setApplyMode('myself');
                  setTargetEmployeeId('');
                }}
              >
                Myself ({me.displayName})
              </Button>
              <Button
                variant={applyMode === 'other' ? 'primary' : 'secondary'}
                size="sm"
                type="button"
                onClick={() => {
                  setApplyMode('other');
                  const first = otherEmployees[0];
                  if (!targetEmployeeId && first) {
                    setTargetEmployeeId(first.value);
                  }
                }}
              >
                On Behalf of Team Member
              </Button>
            </div>
            {applyMode === 'other' ? (
              <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <Select
                  id="f-target-emp"
                  name="targetEmployeeId"
                  value={targetEmployeeId}
                  onChange={(val) => setTargetEmployeeId(val)}
                  fullWidth
                  options={otherEmployees}
                />
                {showField('employee') ? (
                  <span className="field-error">{fieldErrors.employee}</span>
                ) : null}
                <div className="alert-banner is-info">
                  <Info size={16} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden />
                  <span>
                    Submitting leave on behalf of an absent team member. You will be recorded as the
                    submitter, and the employee will be notified.
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="quick-dates" aria-label="Quick date presets">
            <span className="note" style={{ margin: 0, marginRight: 4 }}>
              Quick pick:
            </span>
            <button type="button" className="quick-date-chip" onClick={() => pickPreset(todayIso)}>
              Today
            </button>
            <button
              type="button"
              className="quick-date-chip"
              onClick={() => pickPreset(tomorrowIso)}
            >
              Tomorrow
            </button>
            <button
              type="button"
              className="quick-date-chip"
              onClick={() => pickPreset(nextWorkIso)}
            >
              Next working day
            </button>
          </div>
          <div className="two">
            <div className="field">
              <label htmlFor="f-from">From</label>
              <input
                id="f-from"
                className="input"
                type="date"
                value={startDate}
                onChange={(e) => handleFromChange(e.target.value)}
                required
                aria-invalid={Boolean(showField('startDate'))}
                aria-describedby={showField('startDate') ? 'f-from-err' : undefined}
              />
              {showField('startDate') ? (
                <span id="f-from-err" className="field-error">
                  {fieldErrors.startDate}
                </span>
              ) : null}
            </div>
            <div className="field">
              <label htmlFor="f-to">To</label>
              <input
                id="f-to"
                className="input"
                type="date"
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => setTo(e.target.value)}
                required
                aria-invalid={Boolean(showField('endDate'))}
                aria-describedby={showField('endDate') ? 'f-to-err' : undefined}
              />
              {showField('endDate') ? (
                <span id="f-to-err" className="field-error">
                  {fieldErrors.endDate}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ padding: 0, marginBottom: 8 }}>Duration</legend>
          <div className="segmented">
            {(
              [
                ['full', 'Full day'],
                ['am', 'Half day — morning'],
                ['pm', 'Half day — afternoon'],
              ] as const
            ).map(([d, label]) => (
              // Explicit id/htmlFor rather than a wrapping label: the wrapped form left
              // these radios with no accessible name, so a screen reader announced "on".
              <div key={d} className="segmented-opt">
                <input
                  id={`dur-${d}`}
                  type="radio"
                  name="dur"
                  value={d}
                  checked={duration === d}
                  onChange={() => setDur(d)}
                />
                <label htmlFor={`dur-${d}`}>{label}</label>
              </div>
            ))}
          </div>
          {duration !== 'full' && startDate && endDate && endDate > startDate ? (
            <p className="hint" style={{ margin: '6px 0 0' }}>
              Only the first day is a half day. The other days count as full days.
            </p>
          ) : null}
        </fieldset>

        <div className="field">
          <label htmlFor="f-reason">Reason</label>
          <textarea
            id="f-reason"
            className="textarea"
            rows={3}
            placeholder="Brief note for your approver…"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            minLength={3}
            aria-invalid={Boolean(showField('reason'))}
            aria-describedby={showField('reason') ? 'f-reason-err' : undefined}
          />
          {showField('reason') ? (
            <span id="f-reason-err" className="field-error">
              {fieldErrors.reason}
            </span>
          ) : null}
        </div>

        <div className="field">
          <label htmlFor="f-file">Attachment (optional, if the policy requires it)</label>
          <input
            id="f-file"
            type="file"
            accept=".pdf,.png,.jpg,.jpeg"
            disabled={uploading}
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              e.target.value = '';
              void onFile(f);
            }}
          />
          {uploading ? (
            <span className="hint">Uploading attachment…</span>
          ) : fileName ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
              <Paperclip size={14} style={{ color: 'var(--accent-default)' }} aria-hidden />
              <span className="hint" style={{ color: 'var(--text-primary)' }}>
                {fileName}
              </span>
              <button
                type="button"
                className="btn-ghost"
                aria-label="Remove attachment"
                onClick={() => {
                  setFileId(null);
                  setFileName(null);
                }}
              >
                <X size={14} aria-hidden />
              </button>
            </div>
          ) : null}
          {uploadError ? (
            <span role="alert" className="form-error">
              {uploadError}
            </span>
          ) : null}
        </div>

        {hasLop && split ? (
          <label className="lop-confirm-box">
            <input
              type="checkbox"
              checked={confirmLop}
              onChange={(e) => setConfirmedLop(e.target.checked ? split.lopHalfDays : null)}
              required
            />
            <span>
              I understand that {dayCount(split.lopHalfDays)} of this request will be loss of pay
              (unpaid) and {dayCount(split.paidHalfDays)} will be paid leave.
            </span>
          </label>
        ) : null}

        {message ? (
          <div role="alert" className="alert-banner is-error">
            <AlertCircle
              size={16}
              strokeWidth={2}
              style={{ marginTop: 2, flexShrink: 0 }}
              aria-hidden
            />
            <span>{message}</span>
          </div>
        ) : null}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Button variant="primary" type="submit" disabled={submitting}>
            {submitting
              ? 'Sending…'
              : preview.data?.workingDays
                ? `Send request · ${preview.data.workingDays} day${preview.data.workingDays === '1' ? '' : 's'}`
                : 'Send request'}
          </Button>
          <Button type="button" onClick={() => void nav('/')}>
            Cancel
          </Button>
        </div>
        <p className="note" style={{ margin: 0 }}>
          Your approver is told in the app as soon as it is sent.
        </p>
      </form>

      <aside className="summary-sticky">
        <div className="card">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 12,
            }}
          >
            <h2 style={{ margin: 0, fontSize: 14.5 }}>Request summary</h2>
            {preview.isFetching ? (
              <span className="note" style={{ margin: 0 }}>
                Calculating…
              </span>
            ) : null}
          </div>
          <dl className="summary-dl">
            <dt>Remaining balance</dt>
            <dd>
              {preview.data
                ? dayCount(Math.max(0, preview.data.availableHalfDays))
                : (fallbackBalance ?? '—')}
            </dd>
            <dt>Working days requested</dt>
            <dd>{preview.data?.workingDays ?? (startDate && endDate ? '—' : 'Pick dates')}</dd>
            <dt>Holidays skipped</dt>
            <dd>{preview.data?.skipped ?? '—'}</dd>
            <dt>Paid days</dt>
            <dd>{split ? dayCount(split.paidHalfDays) : '—'}</dd>
            <dt>Loss of pay days</dt>
            <dd
              data-testid="lop-days"
              style={
                split && split.lopHalfDays > 0
                  ? { color: 'var(--status-rejected-fg)', fontWeight: 700 }
                  : undefined
              }
            >
              {split ? dayCount(split.lopHalfDays) : '—'}
            </dd>
            <dt>Reporting manager</dt>
            <dd>
              {preview.data?.approver ??
                fallbackApprover ??
                (previewQ ? 'Working it out…' : 'Select dates to check')}
            </dd>
          </dl>

          {preview.isError ? (
            <div role="alert" className="alert-banner is-error" style={{ marginTop: 12 }}>
              <AlertCircle size={16} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden />
              <span>
                {preview.error instanceof ApiError
                  ? preview.error.message
                  : 'Could not calculate those dates.'}
              </span>
            </div>
          ) : null}

          {split && split.lopHalfDays > 0 ? (
            <div role="note" className="alert-banner is-error" style={{ marginTop: 12 }}>
              <div>
                <strong>Loss of pay:</strong> you have{' '}
                {daysLabel(Math.max(0, preview.data!.availableHalfDays))} days of leave left.{' '}
                {dayCount(split.paidHalfDays)} will be paid leave and{' '}
                <strong>{dayCount(split.lopHalfDays)}</strong> will be recorded as loss of pay
                (LOP). The request is still sent for approval.
              </div>
            </div>
          ) : null}

          {preview.data?.ownOverlap ? (
            <div role="alert" className="alert-banner is-error" style={{ marginTop: 12 }}>
              <AlertCircle size={16} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden />
              <span>
                These dates overlap a leave request you already have. Change the dates before
                submitting.
              </span>
            </div>
          ) : null}
        </div>

        <div className="card">
          <h2 style={{ margin: '0 0 10px', fontSize: 14.5 }}>Who else is out</h2>
          {(preview.data?.overlaps ?? []).length === 0 ? (
            <p className="note" style={{ margin: 0 }}>
              {startDate && endDate ? 'No overlaps in range.' : 'Pick dates to see team overlaps.'}
            </p>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
              {(preview.data?.overlaps ?? []).map((o) => (
                <li key={o.name + o.when} style={{ fontSize: 13.5 }}>
                  <strong>{o.name}</strong> <span className="note">{o.when}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="note" style={{ margin: 0 }}>
          Signed in as {me.displayName}.
        </p>
      </aside>
    </section>
  );
}
