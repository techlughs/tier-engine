import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import { env } from '../src/config/env.js';
import { pool } from '../src/db/pool.js';
import { DunningWorker } from '../src/services/dunningWorker.js';

describe('MeterPulse Billing & Metering API', () => {
    beforeAll(async () => {
        await pool.query('TRUNCATE users CASCADE');
    });

    afterAll(async () => {
        await pool.end();
    });

    it('registers an org, meters usage with overage calculation, and runs dunning cancellation', async () => {
        const reg = await request(app).post('/api/auth/register').send ({
            email: 'founder@tcme.io',
            password: 'Password123!',
            orgName: 'Tcme Cloud',
            planId: 'starter',
        });

        expect(reg.status).toBe(201);
        const token = reg.body.token as string;

        const usageRes = await request(app)
           .post('/api/subscriptions/me/usage')
           .set('Authorization', `Bearer ${token}`)
           .send({ metric: 'api_requests', units: 12500 });

          expect(usageRes.status).toBe(201);

          const overview = await request(app)
          .get('/api/subscriptions/me')
          .set('Authorization', `Bearer ${token}`);

          expect(overview.status).toBe(200);
          expect(overview.body.metering.overageUnits).toBe(2500);
          expect(overview.body.metering.projectedTotalCents).toBe(2900 + 2500 * 2);

          const subId = overview.body.subscription.id as string;

          const failWebhook = await request(app)
          .post('/api/webhooks/billing')
          .set('x-webhook-secret', env.WEBHOOK_SECRET)
          .send({
            eventId: 'evt_fail_101',
            type: 'invoice.payment_failed',
            subscriptionId: subId,
            amountCents: 7900,
            failureReason: 'insufficient_funds',
          });

          expect(failWebhook.status).toBe(202);

          const worker = new DunningWorker();
          await pool.query(`UPDATE subscriptions SET next_dunning_at = NOW() - INTERVAL '1 minute' WHERE id = $1`, [subId]);
          await worker.processDueSubscriptions();

          await pool.query(`UPDATE subscriptions SET next_dunning_at = NOW() - INTERVAL '1 minute' WHERE id = $1`, [subId]);
          await worker.processDueSubscriptions();

          const finalOverview = await request(app)
          .get('/api/subscriptions/me')
          .set('Authorization', `Bearer ${token}`);

          expect(finalOverview.body.subscription.status).toBe('canceled');
    });
});