import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { Button } from '@sns/ui';
import { api, ApiError } from '../api.js';
import { setupPayload } from '../setup-form.js';

export function SetupPage({
  setupTokenRequired = false,
  sampleDataAllowed = false,
}: {
  setupTokenRequired?: boolean;
  sampleDataAllowed?: boolean;
}) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [form, setForm] = useState({
    companyName: 'Simon & Sons',
    timezone: 'Asia/Kolkata',
    leaveYearStartMonth: 1,
    leaveYearStartDay: 1,
    adminName: '',
    adminEmail: '',
    adminPassword: '',
    loadSampleData: false,
    setupToken: '',
  });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await api('/api/v1/setup', {
        method: 'POST',
        body: JSON.stringify(
          setupPayload(
            { ...form, loadSampleData: sampleDataAllowed && form.loadSampleData },
            setupTokenRequired,
          ),
        ),
      });
      await api('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: form.adminEmail, password: form.adminPassword }),
      });
      await qc.invalidateQueries();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Setup failed.');
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="login-pane" style={{ minHeight: '100vh', maxWidth: 560, margin: '0 auto' }}>
      <div className="brand">
        <div className="mark">S</div>
        <span className="brand-name">Simon &amp; Sons</span>
        <span className="brand-chip">Leave OS</span>
      </div>
      <form
        onSubmit={(e) => void onSubmit(e)}
        className="page-stack"
        style={{ maxWidth: 480, margin: '32px 0' }}
      >
        <div>
          <h1 style={{ fontSize: 32, letterSpacing: '-0.03em', margin: '0 0 8px' }}>First run</h1>
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
            This creates the first administrator on this machine, along with a starter set of leave
            types and rules you can edit in Settings.
          </p>
        </div>
        {error ? (
          <div role="alert" className="alert-banner is-error">
            <AlertCircle size={16} style={{ marginTop: 2, flexShrink: 0 }} aria-hidden />
            <span>{error}</span>
          </div>
        ) : null}
        <div className="field">
          <label htmlFor="s-co">Company name</label>
          <input
            id="s-co"
            className="input"
            required
            value={form.companyName}
            onChange={(e) => setForm({ ...form, companyName: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="s-tz">Time zone</label>
          <input
            id="s-tz"
            className="input"
            required
            value={form.timezone}
            onChange={(e) => setForm({ ...form, timezone: e.target.value })}
          />
        </div>
        <div className="two">
          <div className="field">
            <label htmlFor="s-m">Leave year month</label>
            <input
              id="s-m"
              className="input"
              type="number"
              min={1}
              max={12}
              value={form.leaveYearStartMonth}
              onChange={(e) => setForm({ ...form, leaveYearStartMonth: Number(e.target.value) })}
            />
          </div>
          <div className="field">
            <label htmlFor="s-d">Leave year day</label>
            <input
              id="s-d"
              className="input"
              type="number"
              min={1}
              max={31}
              value={form.leaveYearStartDay}
              onChange={(e) => setForm({ ...form, leaveYearStartDay: Number(e.target.value) })}
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="s-name">Administrator name</label>
          <input
            id="s-name"
            className="input"
            required
            value={form.adminName}
            onChange={(e) => setForm({ ...form, adminName: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="s-email">Administrator email</label>
          <input
            id="s-email"
            className="input"
            type="email"
            required
            value={form.adminEmail}
            onChange={(e) => setForm({ ...form, adminEmail: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="s-pass">Password (12+ characters)</label>
          <div className="pass-input-wrap">
            <input
              id="s-pass"
              className="input"
              type={showAdminPass ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={12}
              value={form.adminPassword}
              onChange={(e) => setForm({ ...form, adminPassword: e.target.value })}
            />
            <button
              type="button"
              className="pass-toggle"
              aria-label={showAdminPass ? 'Hide password' : 'Show password'}
              onClick={() => setShowAdminPass((v) => !v)}
            >
              {showAdminPass ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
            </button>
          </div>
        </div>
        {setupTokenRequired ? (
          <div className="field">
            <label htmlFor="s-token">Setup token</label>
            <input
              id="s-token"
              className="input"
              type="password"
              required
              autoComplete="off"
              value={form.setupToken}
              onChange={(e) => setForm({ ...form, setupToken: e.target.value })}
            />
          </div>
        ) : sampleDataAllowed ? (
          <label className="inline-opt">
            <input
              type="checkbox"
              checked={form.loadSampleData}
              onChange={(e) => setForm({ ...form, loadSampleData: e.target.checked })}
            />
            Load the Simon &amp; Sons sample organisation (17 people, @sns.test)
          </label>
        ) : null}
        <Button variant="primary" type="submit" disabled={pending}>
          {pending ? 'Creating…' : 'Create administrator'}
        </Button>
      </form>
    </main>
  );
}
