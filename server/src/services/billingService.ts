import { pool } from '../db/pool.js';

export async function getSubscriptionOverview(userId: string) {
    const subRes = await pool.query(
        `SELECT s.id, s.status, s.current_period_start, s.current_period_end,
                s.dunning_attempts, s.next_dunning_at,
                p.id AS plan_id, p.name AS plan_name, p.monthly_price_cents,
                p.included_units, p.overage_unit_cents
        FROM subscriptions s
        JOIN plans p ON p.id = s.plan_id
        WHERE s.user_id = $1`,
        [userId]
    );

    const sub = subRes.rows[0];
    if (!sub) return null;

    const usageRes = await pool.query<{ total_units: string }>(
        `SELECT COALESCE(SUM(units), 0)::text AS total_units
        FROM usage_records
        WHERE subscription_id = $1 AND recorded_at >= $2`,
        [sub.id, sub.current_period_start]
    );

    const usedUnits = Number(usageRes.rows[0]?.total_units ?? 0);
    const overageUnits = Math.max(0, usedUnits - sub.included_units);
    const projectedTotalCents = sub.monthly_price_cents + overageUnits * sub.overage_unit_cents;

    const invoiceRes = await pool.query(
        `SELECT id, external_event_id, amount_cents, failure_reason, created_at
        FROM invoices
            where subscription_id = $1
            ORDER BY created_at DESC
            LIMIT 10`,
            [sub.id]
    );

    const recentUsageRes = await pool.query(
    `SELECT id, metric, units, recorded_at
     FROM usage_records
     WHERE subscription_id = $1
     ORDER BY recorded_at DESC
     LIMIT 10`,
    [sub.id]
  );

    return {
        subscription: sub,
        metering: {
            usedUnits,
            includedUnits: sub.included_units,
            overageUnits,
            projectedTotalCents
        },
        invoices: invoiceRes.rows,
        recentUsage: recentUsageRes.rows,
    };
}

export async function recordUsage(userId: string, metric: string, units: number) {
    const subRes = await pool.query<{ id: string; status: string }>(
            `SELECT id, status FROM subscriptions WHERE user_id = $1`,
            [userId]
    );

    const sub = subRes.rows[0];
    if(!sub) {
        throw new Error('Subscription not found');
    }

    if (sub.status === 'canceled') {
        return { allowed: false, reason: 'Subscription is canceled' };
    }

    await pool.query(
        `INSERT INTO usage_records (subscription_id, metric, units) VALUES ($1, $2, $3)`,
        [sub.id, metric, units]
    );
    return { allowed: true };
}

export async function changePlan(userId: string, planId: string) {
    const planCheck = await pool.query(`SELECT id FROM plans WHERE id = $1`, [planId]);
    if (!planCheck.rows[0]) {
        return false;
    }

    const updated = await pool.query(
        `UPDATE subscriptions
        SET plan_id = $2, updated_at = NOW()
        WHERE user_id = $1
        RETURNING id`,
        [userId, planId]
    );

    return (updated.rowCount ?? 0) > 0;
}

export async function handleBillingEvent(input: {
    eventId: string;
    type: 'invoice.paid' | 'invoice.payment_failed';
    subscriptionId: string;
    amountCents: number;
    failureReason?: string;
}) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const invoiceStatus = input.type === 'invoice.paid' ? 'paid' : 'failed';
        const inserted = await client.query(
            `INSERT INTO invoices (subscription_id, external_event_id, amount_cents, status, failure_reason)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT ( external_event_id) DO NOTHING
            RETURNING id`,
            [
                input.subscriptionId,
                input.eventId,
                input.amountCents,
                invoiceStatus,
                input.failureReason ?? null,
            ]
        );

        if (inserted.rowCount === 0) {
            await client.query('COMMIT');
            return { duplicate: true };
        }

        if (input.type === 'invoice.paid') {
            await client.query(
               `UPDATE subscriptions
               SET status = 'active',
               dunning_attempts = 0,
               next_dunning_at = NULL,
               current_period_start = NOW(),
               current_period_end = NOW() + INTERVAL '30 days',
               updated_at = NOW()
               WHERE id = $1`,
               [input.subscriptionId]
            );
        } else {
            await client.query(
                `UPDATE subscriptions
                SET status = 'past_due',
                dunning_attempts = dunning_attempts + 1,
                next_dunning_at = NOW() + INTERVAL '24 hours',
                updated_at = NOW()
                WHERE id = $1`,
                [input.subscriptionId]
                
            );
        }
        await client.query('COMMIT');
        return { duplicate: false };
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}