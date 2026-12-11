import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { Button, EmptyState, ErrorState, Skeleton, StatusPill } from '@sns/ui';
import { api, ApiError, can, type Me } from '../api.js';
import { formatDateTime } from '../format.js';

type Device = {
  id: string;
  status: 'pending' | 'approved' | 'revoked';
  userAccountId: string | null;
  userEmail: string | null;
  userName: string | null;
  label: string | null;
  lanIp: string | null;
  lastSeenAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
};

type Settings = { enabled: boolean; requireApproval: boolean; ipMatch: boolean };

type Payload = { devices: Device[]; settings: Settings };

const FILTERS = ['pending', 'approved', 'revoked', 'all'] as const;
const FILTER_LABEL: Record<(typeof FILTERS)[number], string> = {
  pending: 'Pending',
  approved: 'Approved',
  revoked: 'Revoked',
  all: 'All',
};

export function DevicesPage({ me }: { me: Me }) {
  const allowed = can(me, 'workstation.manage');
  const qc = useQueryClient();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('pending');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [rebind, setRebind] = useState<{ id: string; userId: string } | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;

  const q = useQuery({
    queryKey: ['devices'],
    queryFn: () => api<Payload>('/api/v1/admin/devices'),
    enabled: allowed,
  });

  async function run(path: string, body: unknown, okText: string) {
    setMsg(null);
    setSettingsError(null);
    try {
      await api(path, { method: 'POST', body: JSON.stringify(body) });
      setMsg({ ok: true, text: okText });
      setRebind(null);
      await qc.invalidateQueries({ queryKey: ['devices'] });
    } catch (err) {
      setMsg({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Could not update that browser.',
      });
    }
  }

  async function saveSettings(next: Settings) {
    setSettingsError(null);
    setMsg(null);
    try {
      await api('/api/v1/settings/device-binding', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      setMsg({ ok: true, text: 'Device settings saved.' });
      await qc.invalidateQueries({ queryKey: ['devices'] });
    } catch (err) {
      setSettingsError(err instanceof ApiError ? err.message : 'Could not save settings.');
    }
  }

  if (!allowed) {
    return (
      <ErrorState
        title="You do not have permission to view browsers"
        body="Ask an administrator to approve browsers and change device binding."
      />
    );
  }
  if (!online) {
    return (
      <ErrorState
        title="This browser is offline"
        body="Reconnect to the office network, then try again."
        onRetry={() => void q.refetch()}
      />
    );
  }
  if (q.isPending) return <Skeleton rows={6} />;
  if (q.isError || !q.data) {
    const err = q.error;
    const network = err instanceof ApiError && err.code === 'NETWORK';
    return (
      <ErrorState
        title={network ? 'Cannot reach the Leave OS server' : 'Could not load browsers'}
        body={
          network
            ? 'The office computer may be off, asleep, or disconnected from the network.'
            : err instanceof Error
              ? err.message
              : 'Try again in a moment.'
        }
        requestId={err instanceof ApiError ? err.requestId : undefined}
        onRetry={() => void q.refetch()}
      />
    );
  }

  const { devices, settings } = q.data;
  const counts: Record<(typeof FILTERS)[number], number> = {
    pending: devices.filter((d) => d.status === 'pending').length,
    approved: devices.filter((d) => d.status === 'approved').length,
    revoked: devices.filter((d) => d.status === 'revoked').length,
    all: devices.length,
  };
  const shown = filter === 'all' ? devices : devices.filter((d) => d.status === filter);
  const stale = q.isFetching && q.isError;

  return (
    <div className="page-stack">
      <div className="page-bar">
        <p className="page-bar-desc">
          Each browser gets a signed cookie. Approve it to bind it to one person. A different person
          cannot sign in on a bound browser, and that person cannot sign in on someone else&apos;s.
        </p>
      </div>

      {stale ? (
        <div className="alert-banner is-warn" role="status">
          <span>Showing the last list. A refresh failed — try again.</span>
        </div>
      ) : null}

      {msg ? (
        <div role="status" className={`alert-banner ${msg.ok ? 'is-success' : 'is-error'}`}>
          {msg.ok ? (
            <CheckCircle2 size={16} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden />
          ) : (
            <AlertCircle size={16} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden />
          )}
          <span>{msg.text}</span>
        </div>
      ) : null}

      <section className="card" aria-label="Device binding settings">
        <h2 style={{ margin: '0 0 12px', fontSize: 15 }}>Binding settings</h2>
        {settingsError ? (
          <p className="form-error" role="alert" style={{ marginBottom: 10 }}>
            {settingsError}
          </p>
        ) : null}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label className="inline-opt">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => void saveSettings({ ...settings, enabled: e.target.checked })}
            />
            <span>Binding enabled</span>
          </label>
          <label className="inline-opt">
            <input
              type="checkbox"
              checked={settings.requireApproval}
              onChange={(e) =>
                void saveSettings({ ...settings, requireApproval: e.target.checked })
              }
            />
            <span>Require approval before a new browser is bound</span>
          </label>
          <label className="inline-opt">
            <input
              type="checkbox"
              checked={settings.ipMatch}
              onChange={(e) => void saveSettings({ ...settings, ipMatch: e.target.checked })}
            />
            <span>Also require the recorded LAN address</span>
          </label>
        </div>
      </section>

      <div className="toolbar" role="tablist" aria-label="Filter browsers">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            className="chip"
            aria-selected={filter === f}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {FILTER_LABEL[f]} ({counts[f]})
          </button>
        ))}
      </div>

      {devices.length === 0 ? (
        <div className="card">
          <EmptyState
            title="No browsers yet"
            body="A browser appears here the first time someone signs in from it."
          />
        </div>
      ) : shown.length === 0 ? (
        <div className="card">
          <EmptyState
            title={`No ${filter} browsers`}
            body="Clear the filter to see every browser that has signed in."
            action={<Button onClick={() => setFilter('all')}>Show all</Button>}
          />
        </div>
      ) : (
        <div className="card card-flush">
          <div className="table-wrap">
            <table className="data">
              <caption className="sr-only">Registered browsers</caption>
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Status</th>
                  <th>LAN address</th>
                  <th>Last sign-in</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <strong>{d.userName || d.userEmail || 'Unknown'}</strong>
                      {d.userEmail ? (
                        <div className="note" style={{ margin: 0 }}>
                          {d.userEmail}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <StatusPill status={d.status} />
                    </td>
                    <td className="mono">{d.lanIp || '—'}</td>
                    <td className="mono">
                      {formatDateTime(d.lastLoginAt || d.lastSeenAt || d.createdAt)}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {d.status !== 'approved' ? (
                          <Button
                            variant="success"
                            size="sm"
                            onClick={() =>
                              void run(`/api/v1/admin/devices/${d.id}/approve`, {}, 'Approved.')
                            }
                          >
                            Approve
                          </Button>
                        ) : (
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() =>
                              void run(`/api/v1/admin/devices/${d.id}/revoke`, {}, 'Revoked.')
                            }
                          >
                            Revoke
                          </Button>
                        )}
                        <Button
                          size="sm"
                          onClick={() => setRebind({ id: d.id, userId: d.userAccountId ?? '' })}
                        >
                          Rebind
                        </Button>
                      </div>
                      {rebind?.id === d.id ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!rebind.userId.trim()) {
                              setMsg({
                                ok: false,
                                text: 'Enter the account id to bind this browser to.',
                              });
                              return;
                            }
                            void run(
                              `/api/v1/admin/devices/${d.id}/rebind`,
                              { userId: rebind.userId.trim() },
                              'Rebound.',
                            );
                          }}
                          style={{
                            marginTop: 10,
                            display: 'flex',
                            gap: 8,
                            alignItems: 'flex-end',
                            flexWrap: 'wrap',
                          }}
                        >
                          <div className="field" style={{ flex: 1, minWidth: 180 }}>
                            <label htmlFor={`rebind-${d.id}`}>Account id</label>
                            <input
                              id={`rebind-${d.id}`}
                              className="input"
                              style={{ height: 34 }}
                              value={rebind.userId}
                              onChange={(e) => setRebind({ id: d.id, userId: e.target.value })}
                              aria-invalid={msg?.ok === false}
                            />
                          </div>
                          <Button type="submit" variant="primary" size="sm">
                            Save binding
                          </Button>
                          <Button type="button" size="sm" onClick={() => setRebind(null)}>
                            Cancel
                          </Button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
