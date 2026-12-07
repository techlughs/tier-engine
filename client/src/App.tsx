import { useEffect, useState } from 'react';
import { api, type OverviewResponse, type Plan } from './api';
import './App.css';

const DEV_WEBHOOK_SECRET = 'whsec_tierengine_dev_secret_44910';

const kesFormatter = new Intl.NumberFormat('en-KE', {
  style: 'currency',
  currency: 'KES',
  minimumFractionDigits: 2,
});

function formatKes(cents: number): string {
  return kesFormatter.format(cents / 100);
}

type Section = 'overview' | 'metering' | 'plans' | 'invoices';
type WebhookEventType = 'invoice.paid' | 'invoice.payment_failed';

const STATUS_LABELS: Record<OverviewResponse['subscription']['status'], string> = {
  active: 'Active',
  past_due: 'Past due',
  canceled: 'Canceled',
};

function resolveInvoiceState(inv: OverviewResponse['invoices'][number]): string {
  const raw = inv as unknown as Record<string, unknown>;
  if (typeof raw.status === 'string' && raw.status.length > 0) return raw.status;
  if (typeof raw.state === 'string' && raw.state.length > 0) return raw.state;
  return inv.failure_reason ? 'failed' : 'paid';
}

export function App() {
  const [token, setToken] = useState<string>(() => localStorage.getItem('te_token') || '');
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [activeTab, setActiveTab] = useState<Section>('overview');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgName, setOrgName] = useState('');
  const [plans, setPlans] = useState<Plan[]>([]);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [unitsInput, setUnitsInput] = useState(2500);
  const [webhookType, setWebhookType] = useState<WebhookEventType>('invoice.paid');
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
      setError(err instanceof Error ? err.message : 'Failed to record usage');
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

  async function handleDispatchWebhook(e: React.FormEvent) {
    e.preventDefault();
    if (!overview) return;
    setError('');
    setBusy(true);
    try {
      await api.simulateWebhook(DEV_WEBHOOK_SECRET, {
        eventId: `evt_${Date.now()}`,
        type: webhookType,
        subscriptionId: overview.subscription.id,
        amountCents: overview.metering.projectedTotalCents,
        failureReason: webhookType === 'invoice.payment_failed' ? 'insufficient_funds' : undefined,
      });
      await refreshOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Webhook dispatch failed');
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
        <section className="auth-panel">
          <div className="auth-header">
            <span className="brand-dot" />
            <span className="brand-name">TierEngine</span>
          </div>
          <h1>{mode === 'register' ? 'Create billing workspace' : 'Sign in to console'}</h1>
          <p className="muted">
            Subscription lifecycle, metered usage aggregation, and automated dunning.
          </p>

          <div className="segmented">
            <button
              type="button"
              className={mode === 'register' ? 'active' : ''}
              onClick={() => setMode('register')}
            >
              Register
            </button>
            <button
              type="button"
              className={mode === 'login' ? 'active' : ''}
              onClick={() => setMode('login')}
            >
              Sign In
            </button>
          </div>

          <form onSubmit={handleAuth} className="form-stack">
            {mode === 'register' && (
              <label className="field">
                <span>Organization name</span>
                <input
                  placeholder="Acme Infrastructure Ltd"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  required
                />
              </label>
            )}
            <label className="field">
              <span>Work email</span>
              <input
                type="email"
                placeholder="ops@company.co.ke"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>Password</span>
              <input
                type="password"
                placeholder="Min. 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            {error && <p className="error-text">{error}</p>}
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Authenticating...' : mode === 'register' ? 'Create Workspace' : 'Continue'}
            </button>
          </form>
        </section>
      </main>
    );
  }

  if (!overview) {
    return (
      <main className="auth-shell">
        <p className="muted mono">Loading subscription state...</p>
      </main>
    );
  }

  const rawPct = Math.round((overview.metering.usedUnits / overview.metering.includedUnits) * 100);
  const barWidth = Math.min(100, rawPct);
  const isOverQuota = overview.metering.overageUnits > 0;
  const invoices = overview.invoices ?? [];
  const recentUsage = overview.recentUsage ?? [];

  return (
    <div className="console-layout">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-dot" />
          <span>TierEngine</span>
        </div>

        <nav className="sidebar-nav">
          <button
            type="button"
            className={activeTab === 'overview' ? 'nav-item active' : 'nav-item'}
            onClick={() => setActiveTab('overview')}
          >
            Overview
          </button>
          <button
            type="button"
            className={activeTab === 'metering' ? 'nav-item active' : 'nav-item'}
            onClick={() => setActiveTab('metering')}
          >
            Usage &amp; Metering
          </button>
          <button
            type="button"
            className={activeTab === 'plans' ? 'nav-item active' : 'nav-item'}
            onClick={() => setActiveTab('plans')}
          >
            Subscription Plans
          </button>
          <button
            type="button"
            className={activeTab === 'invoices' ? 'nav-item active' : 'nav-item'}
            onClick={() => setActiveTab('invoices')}
          >
            Invoices &amp; Webhooks
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="sub-meta">
            <span className="muted small">Subscription</span>
            <code className="small">{overview.subscription.id.slice(0, 12)}</code>
          </div>
          <button type="button" className="btn-ghost full-width" onClick={logout}>
            Sign Out
          </button>
        </div>
      </aside>

      <div className="workspace">
        <header className="workspace-header">
          <div className="header-left">
            <h2>
              {activeTab === 'overview' && 'Billing Overview'}
              {activeTab === 'metering' && 'Usage & Metering'}
              {activeTab === 'plans' && 'Subscription Plans'}
              {activeTab === 'invoices' && 'Invoices & Webhook Events'}
            </h2>
            {overview.subscription.status !== 'active' && (
              <span className="status-inline">
                <span className={`status-indicator ${overview.subscription.status}`} />
                {STATUS_LABELS[overview.subscription.status]}
              </span>
            )}
            {overview.subscription.dunning_attempts > 0 && (
              <span className="dunning-tag">
                Dunning attempt {overview.subscription.dunning_attempts}/3
              </span>
            )}
          </div>
          <div className="header-right muted small">
            Period ends {new Date(overview.subscription.current_period_end).toLocaleDateString('en-KE')}
          </div>
        </header>

        {error && (
          <div className="alert-bar">
            <span>{error}</span>
            <button type="button" className="alert-close" onClick={() => setError('')}>
              Dismiss
            </button>
          </div>
        )}

        <div className="workspace-body">
          <section className="metric-strip">
            <div className="metric-cell">
              <span className="metric-label">Current Plan</span>
              <div className="metric-number">{overview.subscription.plan_name}</div>
              <span className="metric-foot">Monthly recurring billing</span>
            </div>

            <div className="metric-cell">
              <div className="metric-top">
                <span className="metric-label">Metered Quota (api_requests)</span>
                <span className="mono small">{rawPct}%</span>
              </div>
              <div className="metric-number">
                {overview.metering.usedUnits.toLocaleString()}{' '}
                <span className="metric-denom">/ {overview.metering.includedUnits.toLocaleString()}</span>
              </div>
              <div className="meter-bar">
                <div
                  className={`meter-fill ${isOverQuota ? 'overage' : ''}`}
                  style={{ width: `${barWidth}%` }}
                />
              </div>
            </div>

            <div className="metric-cell">
              <span className="metric-label">Overage Units</span>
              <div className="metric-number">{overview.metering.overageUnits.toLocaleString()}</div>
              <span className="metric-foot">Billed above included tier quota</span>
            </div>

            <div className="metric-cell">
              <span className="metric-label">Accrued Cycle Total</span>
              <div className="metric-number">{formatKes(overview.metering.projectedTotalCents)}</div>
              <span className="metric-foot">Base rate + cycle overage</span>
            </div>
          </section>

          {(activeTab === 'overview' || activeTab === 'metering' || activeTab === 'plans') && (
            <section className="panel-grid">
              {(activeTab === 'overview' || activeTab === 'metering') && (
                <div className="panel">
                  <div className="panel-head">
                    <div>
                      <h3>Ingest Usage Event</h3>
                      <p className="muted small">POST /api/subscriptions/me/usage</p>
                    </div>
                  </div>
                  <form onSubmit={handleLogUsage} className="inline-form">
                    <input
                      type="number"
                      min={1}
                      value={unitsInput}
                      onChange={(e) => setUnitsInput(Number(e.target.value))}
                    />
                    <button type="submit" className="btn-primary" disabled={busy}>
                      Record Units
                    </button>
                  </form>
                  <div className="preset-bar">
                    {[1000, 5000, 12500].map((burst) => (
                      <button
                        key={burst}
                        type="button"
                        className="btn-secondary"
                        disabled={busy}
                        onClick={() => submitUsage(burst)}
                      >
                        +{burst.toLocaleString()} units
                      </button>
                    ))}
                  </div>

                  <div className="panel-divider" />

                  <div className="panel-head">
                    <div>
                      <h3>Webhook Event Dispatch</h3>
                      <p className="muted small">POST /api/webhooks/billing</p>
                    </div>
                  </div>
                  <form onSubmit={handleDispatchWebhook} className="webhook-row">
                    <div className="segmented webhook-select">
                      <button
                        type="button"
                        className={webhookType === 'invoice.paid' ? 'active' : ''}
                        onClick={() => setWebhookType('invoice.paid')}
                      >
                        invoice.paid
                      </button>
                      <button
                        type="button"
                        className={webhookType === 'invoice.payment_failed' ? 'active' : ''}
                        onClick={() => setWebhookType('invoice.payment_failed')}
                      >
                        invoice.payment_failed
                      </button>
                    </div>
                    <button type="submit" className="btn-primary" disabled={busy}>
                      Send Event
                    </button>
                  </form>
                </div>
              )}

              {(activeTab === 'overview' || activeTab === 'plans') && (
                <div className="panel">
                  <div className="panel-head">
                    <div>
                      <h3>Subscription Tiers</h3>
                      <p className="muted small">PATCH /api/subscriptions/me/plan</p>
                    </div>
                  </div>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Tier</th>
                        <th>Monthly Base</th>
                        <th>Included</th>
                        <th>Overage</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {plans.map((p) => {
                        const isCurrent = p.id === overview.subscription.plan_id;
                        return (
                          <tr key={p.id} className={isCurrent ? 'row-active' : ''}>
                            <td>
                              <strong>{p.name}</strong>
                            </td>
                            <td className="mono">{formatKes(p.monthly_price_cents)}</td>
                            <td className="mono">{p.included_units.toLocaleString()}</td>
                            <td className="mono">{formatKes(p.overage_unit_cents)}/u</td>
                            <td className="align-right">
                              <button
                                type="button"
                                className={isCurrent ? 'btn-ghost' : 'btn-secondary'}
                                disabled={isCurrent || busy}
                                onClick={() => handleSwitchPlan(p.id)}
                              >
                                {isCurrent ? 'Current' : 'Switch'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {(activeTab === 'overview' || activeTab === 'invoices' || activeTab === 'metering') && (
            <section className="panel-grid">
              {(activeTab === 'overview' || activeTab === 'invoices') && (
                <div className="panel">
                  <div className="panel-head">
                    <h3>Invoice Ledger</h3>
                    <span className="muted small">{invoices.length} total</span>
                  </div>
                  {invoices.length === 0 ? (
                    <div className="empty-state">No invoices generated in current billing cycle.</div>
                  ) : (
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Timestamp</th>
                          <th>Amount</th>
                          <th>State</th>
                          <th>Failure Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {invoices.map((inv) => {
                          const stateLabel = resolveInvoiceState(inv);
                          return (
                            <tr key={inv.id}>
                              <td className="muted">{new Date(inv.created_at).toLocaleString('en-KE')}</td>
                              <td className="mono">{formatKes(inv.amount_cents)}</td>
                              <td>
                                <span className={`state-tag ${stateLabel.toLowerCase()}`}>
                                  {stateLabel}
                                </span>
                              </td>
                              <td className="mono small muted">{inv.failure_reason || '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {(activeTab === 'overview' || activeTab === 'metering') && (
                <div className="panel">
                  <div className="panel-head">
                    <h3>Usage Event Log</h3>
                    <span className="muted small">Latest {recentUsage.length} events</span>
                  </div>
                  {recentUsage.length === 0 ? (
                    <div className="empty-state">No metered events ingested yet.</div>
                  ) : (
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Metric</th>
                          <th>Units</th>
                          <th className="align-right">Recorded At</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recentUsage.map((item) => (
                          <tr key={item.id}>
                            <td className="mono">{item.metric}</td>
                            <td className="mono">+{item.units.toLocaleString()}</td>
                            <td className="align-right muted">
                              {new Date(item.recorded_at).toLocaleTimeString('en-KE')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;