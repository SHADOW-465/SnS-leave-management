import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, UserCheck, Users } from 'lucide-react';
import { Button, EmptyState, ErrorState, Skeleton } from '@sns/ui';
import { api } from '../api.js';
import { formatRange, initials } from '../format.js';

function shiftIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function todayIso(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function TeamPage({ weekendDays = [0, 6] }: { weekendDays?: number[] }) {
  const today = todayIso();
  const [from, setFrom] = useState(today);
  const q = useQuery({
    queryKey: ['avail', from],
    queryFn: () =>
      api<{
        dates: string[];
        rows: {
          id: string;
          name: string;
          dept: string;
          cells: { kind: string; title: string }[];
        }[];
      }>(`/api/v1/availability?from=${from}&days=14`),
  });

  const parsedDates = useMemo(() => {
    if (!q.data?.dates) return [];
    return q.data.dates.map((d) => {
      const dateObj = new Date(d + 'T00:00:00Z');
      const dow = dateObj.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
      const dayNum = dateObj.getUTCDay();
      const isWeekend = weekendDays.includes(dayNum);
      const isToday = d === today;
      return {
        iso: d,
        dayOfMonth: d.slice(8),
        dow,
        isWeekend,
        isToday,
      };
    });
  }, [q.data?.dates, today, weekendDays]);

  const stats = useMemo(() => {
    if (!q.data?.rows || !parsedDates.length) {
      return { total: 0, inToday: 0, leaveToday: 0, pendingCount: 0 };
    }
    const total = q.data.rows.length;
    const todayIndex = parsedDates.findIndex((d) => d.isToday);
    const refIndex = todayIndex >= 0 ? todayIndex : 0;
    let inToday = 0;
    let leaveToday = 0;
    let pendingCount = 0;

    for (const row of q.data.rows) {
      const refCell = row.cells[refIndex];
      if (refCell) {
        if (refCell.kind === 'approved') leaveToday++;
        else inToday++;
      }
      for (const c of row.cells) {
        if (c.kind === 'pending') pendingCount++;
      }
    }
    return { total, inToday, leaveToday, pendingCount };
  }, [q.data?.rows, parsedDates]);

  if (q.isPending) return <Skeleton rows={6} />;
  if (q.isError) {
    return (
      <ErrorState
        title="Could not load team availability"
        body={
          q.error instanceof Error
            ? q.error.message
            : 'Check that the Leave OS server is running, then try again.'
        }
        onRetry={() => void q.refetch()}
      />
    );
  }

  if (!q.data?.rows.length) {
    return (
      <div className="card">
        <EmptyState
          title="No team members in view"
          body="People in your team or department appear here once they are added in Employees."
        />
      </div>
    );
  }

  const startRange = q.data.dates[0] ?? from;
  const endRange = q.data.dates.at(-1) ?? from;
  const showingToday = from === today;

  return (
    <div className="page" style={{ maxWidth: 1280 }}>
      {/* KPI Stats Grid */}
      <div className="avail-kpi-grid">
        <div className="avail-kpi-card">
          <div
            className="avail-kpi-icon"
            style={{ background: 'var(--accent-subtle-bg)', color: 'var(--accent-default)' }}
          >
            <Users size={18} aria-hidden />
          </div>
          <div>
            <span className="avail-kpi-label">Team Members</span>
            <strong className="avail-kpi-val">{stats.total}</strong>
          </div>
        </div>

        <div className="avail-kpi-card">
          <div
            className="avail-kpi-icon"
            style={{ background: 'var(--status-approved-bg)', color: 'var(--status-approved-fg)' }}
          >
            <UserCheck size={18} aria-hidden />
          </div>
          <div>
            <span className="avail-kpi-label">
              {showingToday ? 'In Office Today' : 'In Office (Start Day)'}
            </span>
            <strong className="avail-kpi-val">{stats.inToday}</strong>
          </div>
        </div>

        <div className="avail-kpi-card">
          <div
            className="avail-kpi-icon"
            style={{ background: 'var(--status-rejected-bg)', color: 'var(--status-rejected-fg)' }}
          >
            <CalendarDays size={18} aria-hidden />
          </div>
          <div>
            <span className="avail-kpi-label">
              {showingToday ? 'On Leave Today' : 'On Leave (Start Day)'}
            </span>
            <strong className="avail-kpi-val">{stats.leaveToday}</strong>
          </div>
        </div>

        <div className="avail-kpi-card">
          <div
            className="avail-kpi-icon"
            style={{ background: 'var(--status-pending-bg)', color: 'var(--status-pending-fg)' }}
          >
            <Clock size={18} aria-hidden />
          </div>
          <div>
            <span className="avail-kpi-label">Pending in Window</span>
            <strong className="avail-kpi-val">{stats.pendingCount}</strong>
          </div>
        </div>
      </div>

      {/* Main Grid Card */}
      <section className="avail-card">
        <div className="avail-card-header">
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 650, color: 'var(--text-primary)' }}>
              14-day team availability
            </h2>
            <p className="note" style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>
              {formatRange(startRange, endRange)}. Scroll horizontally on smaller screens.
            </p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <Button size="sm" onClick={() => setFrom((f) => shiftIso(f, -14))}>
                <ChevronLeft size={14} aria-hidden />
                Previous 14 days
              </Button>
              <Button size="sm" disabled={showingToday} onClick={() => setFrom(today)}>
                Today
              </Button>
              <Button size="sm" onClick={() => setFrom((f) => shiftIso(f, 14))}>
                Next 14 days
                <ChevronRight size={14} aria-hidden />
              </Button>
            </div>

            <div className="avail-legend">
              <div className="legend-item">
                <span className="legend-swatch swatch-in" />
                <span>In office</span>
              </div>
              <div className="legend-item">
                <span className="legend-swatch swatch-pending" />
                <span>Pending</span>
              </div>
              <div className="legend-item">
                <span className="legend-swatch swatch-approved" />
                <span>Approved leave</span>
              </div>
              <div className="legend-item">
                <span className="legend-swatch swatch-holiday" />
                <span>Holiday</span>
              </div>
              <div className="legend-item">
                <span className="legend-swatch swatch-weekend" />
                <span>Weekend</span>
              </div>
            </div>
          </div>
        </div>

        <div className="avail-table-wrapper">
          <table className="avail-table">
            <caption className="sr-only">Team availability grid</caption>
            <thead>
              <tr>
                <th className="avail-th-person">Person</th>
                {parsedDates.map((d) => (
                  <th
                    key={d.iso}
                    className={`avail-th-date ${d.isWeekend ? 'is-weekend-col' : ''} ${
                      d.isToday ? 'is-today-col' : ''
                    }`}
                  >
                    <div className="th-dow">{d.dow}</div>
                    <div className="th-day">{d.dayOfMonth}</div>
                    {d.isToday ? <span className="today-badge">Today</span> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {q.data.rows.map((row) => (
                <tr key={row.id} className="avail-tr">
                  <th scope="row" className="avail-td-person">
                    <div className="person-row">
                      <div className="person-avatar">{initials(row.name)}</div>
                      <div className="person-info">
                        <div className="person-name">{row.name}</div>
                        <span className="person-dept">{row.dept}</span>
                      </div>
                    </div>
                  </th>
                  {row.cells.map((c, i) => {
                    const d = parsedDates[i]!;
                    const cellClass = `grid-cell cell-${c.kind} ${
                      d.isWeekend && c.kind === 'in' ? 'cell-weekend' : ''
                    }`;
                    const label = `${row.name} · ${d.dow} ${d.dayOfMonth} (${d.iso}): ${c.title}`;
                    return (
                      <td
                        key={i}
                        className={`avail-td-cell ${d.isWeekend ? 'is-weekend-col' : ''}`}
                      >
                        <div className={cellClass} title={label} aria-label={label}>
                          {c.kind === 'approved' ? (
                            <span className="cell-indicator">Leave</span>
                          ) : c.kind === 'pending' ? (
                            <span className="cell-indicator">Pending</span>
                          ) : c.kind === 'holiday' ? (
                            <span className="cell-indicator">Holiday</span>
                          ) : null}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <style>{`
        .avail-kpi-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          gap: 12px;
        }
        .avail-kpi-card {
          background: var(--surface-default);
          border: 1px solid var(--border-subtle);
          border-radius: 12px;
          padding: 14px 16px;
          display: flex;
          align-items: center;
          gap: 14px;
          box-shadow: var(--shadow-sm);
        }
        .avail-kpi-icon {
          width: 40px;
          height: 40px;
          border-radius: 10px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .avail-kpi-label {
          display: block;
          font-size: 12px;
          font-weight: 600;
          color: var(--text-secondary);
        }
        .avail-kpi-val {
          font-size: 20px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
          color: var(--text-primary);
          line-height: 1.2;
        }
        .avail-card {
          background: var(--surface-default);
          border: 1px solid var(--border-subtle);
          border-radius: 14px;
          padding: 18px 20px;
        }
        .avail-card-header {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          margin-bottom: 16px;
          padding-bottom: 14px;
          border-bottom: 1px solid var(--border-subtle);
        }
        .avail-legend {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 12px;
          font-size: 12px;
          font-weight: 500;
          color: var(--text-secondary);
        }
        .legend-item {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .legend-swatch {
          width: 13px;
          height: 13px;
          border-radius: 4px;
          display: inline-block;
        }
        .swatch-in {
          background: var(--surface-default);
          border: 1.5px solid var(--border-strong);
        }
        .swatch-pending {
          background: var(--status-pending-bg);
          border: 1.5px solid var(--status-pending-fg);
        }
        .swatch-approved {
          background: var(--accent-subtle-bg);
          border: 1.5px solid var(--accent-default);
        }
        .swatch-holiday {
          background: var(--status-rejected-bg);
          border: 1.5px solid var(--status-rejected-fg);
        }
        .swatch-weekend {
          background: var(--surface-sunken);
          border: 1.5px dashed var(--border-strong);
        }
        .avail-table-wrapper {
          overflow-x: auto;
          border: 1px solid var(--border-default);
          border-radius: 10px;
          background: var(--surface-default);
        }
        .avail-table {
          width: 100%;
          min-width: 820px;
          border-collapse: separate;
          border-spacing: 0;
          font-size: 13px;
        }
        .avail-th-person {
          position: sticky;
          left: 0;
          background: var(--surface-raised);
          z-index: 3;
          text-align: left;
          padding: 12px 16px;
          font-size: 12.5px;
          font-weight: 700;
          color: var(--text-primary);
          border-bottom: 1px solid var(--border-default);
          border-right: 1px solid var(--border-default);
          min-width: 180px;
          width: 180px;
        }
        .avail-th-date {
          padding: 8px 4px;
          text-align: center;
          border-bottom: 1px solid var(--border-default);
          border-right: 1px solid var(--border-subtle);
          background: var(--surface-raised);
          min-width: 46px;
        }
        .avail-th-date.is-weekend-col {
          background: var(--surface-sunken);
        }
        .avail-th-date.is-today-col {
          background: var(--accent-subtle-bg);
          border-bottom-color: var(--accent-default);
        }
        .th-dow {
          font-size: 11px;
          font-weight: 700;
          text-transform: uppercase;
          color: var(--text-secondary);
          letter-spacing: 0.04em;
        }
        .th-day {
          font-family: var(--font-mono);
          font-size: 13px;
          font-weight: 700;
          color: var(--text-primary);
          margin-top: 2px;
        }
        .today-badge {
          display: inline-block;
          font-size: 9px;
          font-weight: 700;
          text-transform: uppercase;
          padding: 1px 4px;
          border-radius: 3px;
          background: var(--accent-default);
          color: var(--text-on-accent);
          margin-top: 3px;
        }
        .avail-tr:hover {
          background: var(--surface-raised);
        }
        .avail-tr:hover .avail-td-person {
          background: var(--surface-raised);
        }
        .avail-td-person {
          position: sticky;
          left: 0;
          background: var(--surface-default);
          z-index: 2;
          padding: 10px 16px;
          text-align: left;
          border-bottom: 1px solid var(--border-subtle);
          border-right: 1px solid var(--border-default);
        }
        .person-row {
          display: flex;
          align-items: center;
          gap: 10px;
        }
        .person-avatar {
          width: 32px;
          height: 32px;
          border-radius: 8px;
          background: var(--accent-subtle-bg);
          color: var(--accent-subtle-fg);
          font-weight: 700;
          font-size: 11.5px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .person-name {
          font-weight: 600;
          color: var(--text-primary);
          font-size: 13.5px;
          line-height: 1.2;
          white-space: nowrap;
        }
        .person-dept {
          font-size: 11px;
          color: var(--text-secondary);
          font-weight: 500;
          display: inline-block;
          margin-top: 2px;
        }
        .avail-td-cell {
          padding: 5px 4px;
          text-align: center;
          border-bottom: 1px solid var(--border-subtle);
          border-right: 1px solid var(--border-subtle);
        }
        .avail-td-cell.is-weekend-col {
          background: var(--surface-sunken);
        }
        .grid-cell {
          height: 32px;
          border-radius: 6px;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: default;
          transition:
            border-color 150ms ease,
            background-color 150ms ease;
        }
        .cell-in {
          background: var(--surface-default);
          border: 1px solid var(--border-default);
        }
        .cell-weekend {
          background: var(--surface-sunken);
          border: 1px dashed var(--border-default);
        }
        .cell-approved {
          background: var(--accent-subtle-bg);
          border: 1.5px solid var(--accent-default);
          color: var(--accent-subtle-fg);
          font-weight: 600;
        }
        .cell-pending {
          background: var(--status-pending-bg);
          border: 1.5px solid var(--status-pending-fg);
          color: var(--status-pending-fg);
          font-weight: 600;
        }
        .cell-holiday {
          background: var(--status-rejected-bg);
          border: 1.5px solid var(--status-rejected-fg);
          color: var(--status-rejected-fg);
          font-weight: 600;
        }
        .cell-indicator {
          font-size: 10px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.03em;
          padding: 0 4px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
      `}</style>
    </div>
  );
}
