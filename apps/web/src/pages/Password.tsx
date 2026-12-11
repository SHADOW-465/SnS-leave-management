import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { Button } from '@sns/ui';
import { api, ApiError, type Me } from '../api.js';

/**
 * Choose a new password. Shown on its own when an account must change a temporary
 * password before doing anything else; inside the app when someone changes it by choice.
 */
export function PasswordPage({ me, voluntary = false }: { me: Me; voluntary?: boolean }) {
  const qc = useQueryClient();
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/api/v1/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      await qc.invalidateQueries({ queryKey: ['me'] });
      setDone(true);
      setCurrent('');
      setNew('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main
      className={voluntary ? 'card' : 'login-pane'}
      style={
        voluntary ? { maxWidth: 520 } : { minHeight: '100vh', maxWidth: 460, margin: '0 auto' }
      }
    >
      {voluntary ? null : (
        <div className="brand">
          <div className="mark">S</div>
          <span className="brand-name">Leave OS</span>
        </div>
      )}
      <form
        onSubmit={(e) => void onSubmit(e)}
        className="page-stack"
        style={{ marginTop: voluntary ? 0 : 40 }}
      >
        <div>
          {voluntary ? (
            <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>Choose a new password</h2>
          ) : (
            <h1 style={{ margin: '0 0 8px' }}>Choose a new password</h1>
          )}
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
            {voluntary
              ? 'This updates your sign-in. Nobody else can see or change this password. Other sessions on this account will be signed out.'
              : `${me.displayName}, you signed in with a temporary password. Choose your own before continuing. Nobody else can see the password you pick.`}
          </p>
        </div>
        {done ? (
          <div role="status" className="alert-banner is-success">
            <CheckCircle2 size={16} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden />
            <span>Password changed.</span>
          </div>
        ) : null}
        {error ? (
          <div role="alert" className="alert-banner is-error">
            <AlertCircle size={16} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden />
            <span>{error}</span>
          </div>
        ) : null}
        <div className="field">
          <label htmlFor="p-cur">Current password</label>
          <div className="pass-input-wrap">
            <input
              id="p-cur"
              className="input"
              type={showCurrent ? 'text' : 'password'}
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrent(e.target.value)}
              required
            />
            <button
              type="button"
              className="pass-toggle"
              aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
              onClick={() => setShowCurrent((v) => !v)}
            >
              {showCurrent ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
            </button>
          </div>
        </div>
        <div className="field">
          <label htmlFor="p-new">New password (12+ characters)</label>
          <div className="pass-input-wrap">
            <input
              id="p-new"
              className="input"
              type={showNew ? 'text' : 'password'}
              autoComplete="new-password"
              minLength={12}
              value={newPassword}
              onChange={(e) => setNew(e.target.value)}
              required
            />
            <button
              type="button"
              className="pass-toggle"
              aria-label={showNew ? 'Hide new password' : 'Show new password'}
              onClick={() => setShowNew((v) => !v)}
            >
              {showNew ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
            </button>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button variant="primary" type="submit" disabled={busy} style={{ flex: 1 }}>
            {busy ? 'Updating…' : 'Update password'}
          </Button>
        </div>
      </form>
    </main>
  );
}
