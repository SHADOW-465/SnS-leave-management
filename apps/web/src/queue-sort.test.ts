import { describe, expect, it } from 'vitest';
import { applyErrors } from './apply-form.js';
import { daysWaiting, sortRequests, waitingLabel } from './queue-sort.js';

describe('daysWaiting', () => {
  const now = new Date('2026-12-11T10:00:00Z');
  it('reads SQLite UTC timestamps', () => {
    expect(daysWaiting('2026-12-08 09:00:00', now)).toBe(3);
    expect(daysWaiting('2026-12-11 09:00:00', now)).toBe(0);
  });
  it('handles missing and bad input', () => {
    expect(daysWaiting(null, now)).toBeNull();
    expect(daysWaiting('nonsense', now)).toBeNull();
  });
  it('labels', () => {
    expect(waitingLabel(0)).toBe('Sent today');
    expect(waitingLabel(1)).toBe('Waiting 1 day');
    expect(waitingLabel(4)).toBe('Waiting 4 days');
    expect(waitingLabel(null)).toBe('');
  });
});

describe('sortRequests', () => {
  const rows = [
    { id: 'b', created_at: '2026-12-05 08:00:00', start_date: '2026-12-20' },
    { id: 'a', created_at: '2026-12-01 08:00:00', start_date: '2026-12-30' },
    { id: 'c', submitted_at: '2026-12-09 08:00:00', start_date: '2026-12-15' },
  ];
  it('sorts by age or by start date without touching the input', () => {
    expect(sortRequests(rows, 'oldest').map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(sortRequests(rows, 'newest').map((r) => r.id)).toEqual(['c', 'b', 'a']);
    expect(sortRequests(rows, 'start').map((r) => r.id)).toEqual(['c', 'b', 'a']);
    expect(rows[0]!.id).toBe('b');
  });
});

describe('applyErrors', () => {
  const ok = {
    startDate: '2026-12-14',
    endDate: '2026-12-15',
    reason: 'Family',
    employeeChosen: true,
  };
  it('passes a complete form', () => {
    expect(applyErrors(ok)).toEqual({});
  });
  it('names each missing piece', () => {
    const e = applyErrors({ startDate: '', endDate: '', reason: ' a ', employeeChosen: false });
    expect(Object.keys(e).sort()).toEqual(['employee', 'endDate', 'reason', 'startDate']);
  });
  it('rejects an end before the start', () => {
    expect(applyErrors({ ...ok, endDate: '2026-12-13' }).endDate).toMatch(/before/);
  });
});
