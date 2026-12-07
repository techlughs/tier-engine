import { useEffect, useState } from 'react';
import { api, type OverviewResponse, type Plan } from './api';
import './App.css';

const DEV_WEBHOOK_SECRET = 'whsec_meterpulse_dev_secret_44910';

const kesFormatter = new Intl.NumberFormat('en-KE', {
  style: 'currency',
  currency: 'KES',
  minimumFractionDigits: 2,
});

function formatKes(cents: number): string {
  return kesFormatter.format(cents / 100);
}

export function App() {
  const [token, setToken] = useState<string>(() => localStorage.getItem('te_token') || '');
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgName, setOrgName] = useState('');
  const [plans, setPlans] = useState<Plan[]>([]);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [unitsInput, setUnitsInput] = useState(2500);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.getPlans().then(setPlans).catch(() => {});
  }, []);

  useEffect(() => {
    if (!token) return;
    api
      .getOverview(token)
      .then(setOverview)
      .catch((err: Error) => {
        setError(err.message);
        if (err.message.toLowerCase().includes('token')) {
          localStorage.removeItem('te_token');
          setToken('');
        }
      });
  }, [token]);

  async function refreshOverview() {
    if (!token) return;
    const data = await api.getOverview(token);
    setOverview(data);
  }

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res =
        mode === 'register'
          ? await api.register({ email, password, orgName, planId: 'starter' })
          : await api.login({ email, password });
      localStorage.setItem('te_token', res.token);
      setToken(res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  }

  async function submitUsage(units: number) {
    if (!token || units <= 0) return;
    setError('');
    setBusy(true);
    try {
      await api.recordUsage(token, units);
      await refreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log usage');
    } finally {
      setBusy(false);
    }
  }

  async function handleLogUsage(e: React.FormEvent) {
    e.preventDefault();
    await submitUsage(unitsInput);
  }

  async function handleSwitchPlan(planId: string) {
    setError('');
    setBusy(true);
    try {
      await api.changePlan(token, planId);
      await refreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Plan update failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleBillingEvent(type: 'invoice.paid' | 'invoice.payment_failed') {
    if (!overview) return;
    setError('');
    setBusy(true);
    try {
      await api.simulateWebhook(DEV_WEBHOOK_SECRET, {
        eventId: `evt_${Date.now()}`,
        type,
        subscriptionId: overview.subscription.id,
        amountCents: overview.metering.projectedTotalCents,
        failureReason: type === 'invoice.payment_failed' ? 'insufficient_funds' : undefined,
      });
      await refreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Webhook simulation failed');
    } finally {
      setBusy(false);
    }
  }

  function logout() {
    localStorage.removeItem('te_token');
    setToken('');
    setOverview(null);
  }

  if (!token) {
    return (
      <main className="auth-shell">
        <section className="card auth-card">
          <div className="brand-mark">TE</div>
          <h1>TierEngine</h1>
          <p className="muted">Subscription billing, usage metering, and dunning control plane</p>
          <div className="tabs">
            <button
              type="button"
              className={mode === 'register' ? 'active' : ''}
              onClick={() => setMode('register')}
            >
              Create Workspace
            </button>
            <button
              type="button"
              className={mode === 'login' ? 'active' : ''}
              onClick={() => setMode('login')}
            >
              Sign In
            </button>
          </div>
          <form onSubmit={handleAuth} className="stack">
            {mode === 'register' && (
              <label className="field">
                <span>Organization</span>
                <input
                  placeholder="Savannah Cloud Ltd"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  required
                />
              </label>
            )}
            <label className="field">
              <span>Work Email</span>
              <input
                type="email"
                placeholder="eng@company.co.ke"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>Password</span>
              <input
                type="password"
                placeholder="Minimum 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            {error && <p className="error">{error}</p>}
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'Working...' : mode === 'register' ? 'Launch Workspace' : 'Sign In'}
            </button>
          </form>
        </section>
      </main>
    );
  }

  if (!overview) {
    return (
      <main className="auth-shell">
        <p className="muted">Loading billing telemetry...</p>
      </main>
    );
  }

  const rawPct = Math.round((overview.metering.usedUnits / overview.metering.includedUnits) * 100);
  const barWidth = Math.min(100, rawPct);
  const isOverQuota = overview.metering.overageUnits > 0;

  return (
    <main className="container">
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-mark">TE</div>
          <div>
            <div className="title-row">
              <h1>TierEngine</h1>
              <span className={`badge ${overview.subscription.status}`}>
                {overview.subscription.status.replace('_', ' ').toUpperCase()}
              </span>
            </div>
            <p className="subtext">
              Subscription ID: <code>{overview.subscription.id.slice(0, 8)}</code>
              {overview.subscription.dunning_attempts > 0 && (
                <span className="warn-text">
                  {' '}
                  · Dunning retry {overview.subscription.dunning_attempts} of 3 scheduled
                </span>
              )}
            </p>
          </div>
        </div>
        <button type="button" className="ghost" onClick={logout}>
          Sign Out
        </button>
      </header>

      {error && <div className="error-banner">{error}</div>}

      <section className="kpi-grid">
        <article className="card kpi-card">
          <span className="label">Active Tier</span>
          <div className="kpi-value">{overview.subscription.plan_name}</div>
          <p className="muted">
            Renews {new Date(overview.subscription.current_period_end).toLocaleDateString('en-KE')}
          </p>
        </article>

        <article className="card kpi-card">
          <div className="kpi-header">
            <span className="label">Cycle Consumption</span>
            <span className={isOverQuota ? 'pill-warn' : 'pill-ok'}>{rawPct}%</span>
          </div>
          <div className="kpi-value">
            {overview.metering.usedUnits.toLocaleString()}{' '}
            <span className="kpi-sub">/ {overview.metering.includedUnits.toLocaleString()}</span>
          </div>
          <div className="progress-track">
            <div
              className={`progress-fill ${isOverQuota ? 'overage' : ''}`}
              style={{ width: `${barWidth}%` }}
            />
          </div>
          <p className="muted">
            Overage: <strong>{overview.metering.overageUnits.toLocaleString()}</strong> units
          </p>
        </article>

        <article className="card kpi-card accent-border">
          <span className="label">Projected Cycle Invoice</span>
          <div className="kpi-value gold">
            {formatKes(overview.metering.projectedTotalCents)}
          </div>
          <p className="muted">Base tier fee + metered overage</p>
        </article>
      </section>

      <section className="split-grid">
        <article className="card">
          <div className="section-head">
            <h3>Metered Usage Ingestion</h3>
            <span className="muted">api_requests</span>
          </div>
          <form onSubmit={handleLogUsage} className="row">
            <input
              type="number"
              min={1}
              value={unitsInput}
              onChange={(e) => setUnitsInput(Number(e.target.value))}
            />
            <button type="submit" className="primary" disabled={busy}>
              Ingest Units
            </button>
          </form>
          <div className="preset-row">
            <span className="muted">Quick bursts:</span>
            {[1000, 5000, 12500].map((burst) => (
              <button
                key={burst}
                type="button"
                className="chip"
                disabled={busy}
                onClick={() => submitUsage(burst)}
              >
                +{burst.toLocaleString()}
              </button>
            ))}
          </div>

          <div className="divider" />

          <div className="section-head">
            <h3>Billing Webhook Simulator</h3>
            <span className="muted">Secret Auth</span>
          </div>
          <div className="row">
            <button
              type="button"
              className="success"
              disabled={busy}
              onClick={() => handleBillingEvent('invoice.paid')}
            >
              Simulate invoice.paid
            </button>
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => handleBillingEvent('invoice.payment_failed')}
            >
              Simulate payment_failed
            </button>
          </div>
        </article>

        <article className="card">
          <div className="section-head">
            <h3>Subscription Tiers</h3>
            <span className="muted">Billed Monthly in KES</span>
          </div>
          <div className="plan-list">
            {plans.map((p) => {
              const isCurrent = p.id === overview.subscription.plan_id;
              return (
                <div key={p.id} className={`plan-item ${isCurrent ? 'current' : ''}`}>
                  <div>
                    <div className="plan-title">
                      <strong>{p.name}</strong>
                      <span className="plan-price">{formatKes(p.monthly_price_cents)}/mo</span>
                    </div>
                    <p className="muted small">
                      {p.included_units.toLocaleString()} included units ·{' '}
                      {formatKes(p.overage_unit_cents)}/overage unit
                    </p>
                  </div>
                  <button
                    type="button"
                    className={isCurrent ? 'ghost' : 'primary'}
                    disabled={isCurrent || busy}
                    onClick={() => handleSwitchPlan(p.id)}
                  >
                    {isCurrent ? 'Current' : 'Switch'}
                  </button>
                </div>
              );
            })}
          </div>
        </article>
      </section>

      <section className="split-grid">
        <article className="card">
          <div className="section-head">
            <h3>Invoice Ledger</h3>
            <span className="muted">{overview.invoices.length} records</span>
          </div>
          {overview.invoices.length === 0 ? (
            <p className="muted">No billing events recorded in this cycle.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {overview.invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td>{new Date(inv.created_at).toLocaleString('en-KE')}</td>
                    <td className="mono">{formatKes(inv.amount_cents)}</td>
                    <td>
                      <span className={`status-dot ${inv.status}`}>{inv.status}</span>
                    </td>
                    <td className="muted">{inv.failure_reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </article>

        <article className="card">
          <div className="section-head">
            <h3>Recent Metering Stream</h3>
            <span className="muted">Latest events</span>
          </div>
          {overview.recentUsage.length === 0 ? (
            <p className="muted">No usage events ingested yet.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>Units</th>
                  <th>Recorded</th>
                </tr>
              </thead>
              <tbody>
                {overview.recentUsage.map((item) => (
                  <tr key={item.id}>
                    <td className="mono">{item.metric}</td>
                    <td className="mono">+{item.units.toLocaleString()}</td>
                    <td className="muted">
                      {new Date(item.recorded_at).toLocaleTimeString('en-KE')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </article>
      </section>
    </main>
  );
}

export default App;