import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Button, EmptyState, ErrorState, Skeleton } from '@sns/ui';
import { api } from '../api.js';
import { formatDateTime } from '../format.js';

type AuditEntry = {
  id: string;
  occurred_at: string;
  action: string;
  actor_label: string;
  entity_type: string;
  entity_id: string | null;
};

export function AuditPage() {
  const [search, setSearch] = useState('');
  const q = useQuery({
    queryKey: ['audit'],
    queryFn: () => api<AuditEntry[]>('/api/v1/audit'),
  });

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list = q.data ?? [];
    if (!needle) return list;
    return list.filter((a) =>
      `${a.action} ${a.actor_label} ${a.entity_type} ${a.entity_id ?? ''}`
        .toLowerCase()
        .includes(needle),
    );
  }, [q.data, search]);

  if (q.isPending) return <Skeleton rows={8} />;
  if (q.isError) {
    return (
      <ErrorState
        title="Could not load the audit log"
        body={q.error instanceof Error ? q.error.message : 'Try again in a moment.'}
        onRetry={() => void q.refetch()}
      />
    );
  }

  return (
    <div className="page audit-page">
      <div className="toolbar">
        <label className="sr-only" htmlFor="audit-search">
          Filter audit events
        </label>
        <div className="search-field-wrap">
          <Search size={15} className="search-field-icon" aria-hidden />
          <input
            id="audit-search"
            className="input"
            type="search"
            placeholder="Filter by action, actor or entity…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <span className="note" style={{ margin: '0 0 0 auto' }}>
          {rows.length} {rows.length === 1 ? 'event' : 'events'}
        </span>
      </div>

      <section className="card card-flush">
        {rows.length === 0 ? (
          <EmptyState
            title={search ? `No events matching “${search}”` : 'No audit events recorded yet'}
            body={
              search
                ? 'Clear the filter to view all recorded activity.'
                : 'Sign-ins, leave decisions, and configuration changes appear here.'
            }
            action={
              search ? <Button onClick={() => setSearch('')}>Clear filter</Button> : undefined
            }
          />
        ) : (
          <ul className="audit-list">
            {rows.map((a) => (
              <li key={a.id} className="audit-row">
                <span className="audit-when">{formatDateTime(a.occurred_at)}</span>
                <span className="audit-main">
                  <strong>{a.action}</strong>
                  <span className="audit-entity">
                    {a.entity_type}
                    {a.entity_id ? ` · ${a.entity_id}` : ''}
                  </span>
                </span>
                <span className="audit-actor">{a.actor_label}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <style>{`
        .audit-page .audit-list {
          list-style: none;
          margin: 0;
          padding: 0;
        }
        .audit-page .audit-row {
          display: flex;
          flex-wrap: wrap;
          align-items: baseline;
          gap: 6px 16px;
          padding: 13px 18px;
          border-bottom: 1px solid var(--border-subtle);
        }
        .audit-page .audit-row:last-child {
          border-bottom: 0;
        }
        .audit-page .audit-when {
          font-family: var(--font-mono);
          font-size: 12px;
          color: var(--text-tertiary);
          white-space: nowrap;
          min-width: 145px;
        }
        .audit-page .audit-main {
          flex: 1;
          min-width: 180px;
        }
        .audit-page .audit-entity {
          display: block;
          color: var(--text-secondary);
          font-size: 12.5px;
          font-family: var(--font-mono);
        }
        .audit-page .audit-actor {
          margin-left: auto;
          font-size: 12.5px;
          color: var(--text-secondary);
          font-weight: 500;
        }
      `}</style>
    </div>
  );
}
