const API_BASE = 'http://localhost:4000/api';

export interface Plan {
    id: string;
    name: string;
    monthly_price_cents: number;
    included_units: number;
    overage_unit_cents: number;
}

export interface OverviewResponse {
    subscription: {
        id: string;
        plan_id: string;
        plan_name: string;
        status: 'active' | 'past_due' | 'canceled';
        current_period_end: string;
        dunning_attempts: number;
    };
    metering: {
        usedUnits: number;
        includedUnits: number;
        overageUnits: number;
        projectedTotalCents: number;
    };
    invoices: Array<{
        id: string;
        amount_cents: number;
        status: string;
        failure_reason: string | null;
        created_at: string;
    }>;
    recentUsage: Array<{
        id: number;
        metric: string;
        units: number;
        recorded_at: string;
    }>;
}

async function request<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string>),
    };
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
    const data = await res.json();
    if (!res.ok) {
        throw new Error(data.error || 'Request failed');
    }
    return data as T;
}

export const api = {
    register: (body: { email: string; password: string; orgName: string; planId: string }) =>
        request<{ token: string; user: { orgName: string; email: string} }>('/auth/register', {
            method: 'POST',
            body: JSON.stringify(body),
        }),
    login: (body: { email: string; password: string}) =>
        request<{ token: string; user: { orgName: string; email: string } }>('/auth/login', {
            method: 'POST',
            body: JSON.stringify(body),
        }),
        getPlans: () => request<Plan[]>('/subscriptions/plans'),
        getOverview: ( token: string) => request<OverviewResponse>('/subscriptions/me', {}, token),
        recordUsage: (token: string, units: number) =>
            request('/subscriptions/me/usage', { method: 'POST', body: JSON.stringify({ units })}, token),
        changePlan: (token: string, planId: string) =>
            request('/subscriptions/me/plan', { method: 'PATCH', body: JSON.stringify({ planId }) }, token),
        simulateWebhook: (
            webhookSecret: string,
            body: {
                eventId: string;
                type: 'invoice.paid' | 'invoice.payment_failed';
                subscriptionId: string;
                amountCents: number;
                failureReason?: string;
            }
        ) =>
            request('/webhooks/billing', {
                method: 'POST',
                headers: { 'x-webhook-secret': webhookSecret },
                body: JSON.stringify(body),
            }),
};