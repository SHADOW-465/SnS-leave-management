import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Bell, Eye, EyeOff, ShieldCheck, WifiOff } from 'lucide-react';
import { Button } from '@sns/ui';
import { api, ApiError } from '../api.js';
import { DemoPanel } from './DemoAccounts.js';

const infoCards = (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 420 }}>
    <div>
      <p className="kicker" style={{ marginBottom: 6 }}>
        Office local-first
      </p>
      <h2 style={{ margin: 0, fontSize: 22, letterSpacing: '-0.02em', lineHeight: 1.2 }}>
        Simple leave tracking, on your office computer
      </h2>
    </div>
    <ul className="login-features">
      <li className="login-feature-item">
        <span className="login-feature-icon" aria-hidden>
          <WifiOff size={17} strokeWidth={1.75} />
        </span>
        <div>
          <strong style={{ display: 'block', fontSize: 14 }}>No internet required</strong>
          <span className="note" style={{ margin: 0 }}>
            Core functions run directly on the office host.
          </span>
        </div>
      </li>
      <li className="login-feature-item">
        <span className="login-feature-icon" aria-hidden>
          <Bell size={17} strokeWidth={1.75} />
        </span>
        <div>
          <strong style={{ display: 'block', fontSize: 14 }}>Notifications stay in the app</strong>
          <span className="note" style={{ margin: 0 }}>
            Requests and decisions appear under the bell. No email is sent.
          </span>
        </div>
      </li>
      <li className="login-feature-item">
        <span className="login-feature-icon" aria-hidden>
          <ShieldCheck size={17} strokeWidth={1.75} />
        </span>
        <div>
          <strong style={{ display: 'block', fontSize: 14 }}>Nothing is deleted</strong>
          <span className="note" style={{ margin: 0 }}>
            Accounts are deactivated when staff leave; balances and audit records stay intact.
          </span>
        </div>
      </li>
    </ul>
  </div>
);

export function LoginPage() {
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function performLogin(targetEmail: string, targetPass: string) {
    setPending(true);
    setError(null);
    try {
      await api('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: targetEmail, password: targetPass }),
      });
      await qc.invalidateQueries({ queryKey: ['me'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not sign in.');
    } finally {
      setPending(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    await performLogin(email, password);
  }

  return (
    <main className="login-grid">
      <div className="login-pane">
        <div className="brand">
          <div className="mark">S</div>
          <span className="brand-name">Simon &amp; Sons</span>
          <span className="brand-chip">Leave OS</span>
        </div>
        <div style={{ maxWidth: 420, display: 'flex', flexDirection: 'column', gap: 26 }}>
          <div>
            <h1
              style={{
                margin: '0 0 10px',
                fontSize: 36,
                lineHeight: 1.08,
                letterSpacing: '-0.03em',
                fontWeight: 600,
              }}
            >
              Sign in to Leave OS
            </h1>
            <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
              Apply for leave, approve your team’s requests, and run the monthly leave report — all
              in one place.
            </p>
          </div>
          <form
            onSubmit={(e) => void onSubmit(e)}
            style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
          >
            {error ? (
              <div role="alert" className="alert-banner is-error">
                <AlertCircle size={16} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden />
                <span>{error}</span>
              </div>
            ) : null}
            <div className="field">
              <label htmlFor="lg-email">Username, email or employee ID</label>
              <input
                id="lg-email"
                className="input"
                type="text"
                placeholder="vijay.anand, name@company.com or SNS-1005"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="lg-pass">Password</label>
              <div className="pass-input-wrap">
                <input
                  id="lg-pass"
                  className="input"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="pass-toggle"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
                </button>
              </div>
            </div>
            <Button variant="primary" type="submit" disabled={pending} style={{ height: 44 }}>
              {pending ? 'Signing in…' : 'Continue'}
            </Button>
          </form>
        </div>
        <p className="note" style={{ margin: 0 }}>
          Role comes from your account. There is nothing to pick on this screen.
        </p>
      </div>
      <aside className="login-aside">
        {import.meta.env.DEV ? (
          <DemoPanel
            pending={pending}
            fallback={infoCards}
            onSignIn={(e, p) => {
              setEmail(e);
              setPassword(p);
              void performLogin(e, p);
            }}
          />
        ) : (
          infoCards
        )}
      </aside>
    </main>
  );
}
