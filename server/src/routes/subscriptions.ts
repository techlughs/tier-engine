import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool.js';
import { type AuthRequest, requireAuth } from '../middleware/auth.js';
import { changePlan, getSubscriptionOverview, recordUsage } from '../services/billingService.js';

export const subscriptionsRouter = Router();

subscriptionsRouter.get('/plans', async (_req, res, next) => {
    try {
        const result = await pool.query(`SELECT * FROM plans ORDER BY monthly_price_cents ASC`);
        res.json(result.rows);
    } catch (err) {
        next(err);
    }
});

subscriptionsRouter.get('/me', requireAuth, async (req: AuthRequest, res, next) => {
    try {
        const overview = await getSubscriptionOverview(req.userId!);
        if (!overview) {
            res.status(404).json({ error: 'Subscription not found' });
            return;
        }
        res.json(overview);
    } catch (err) {
        next (err);
    }
});

const usageSchema = z.object({
    metric: z.string().min(1).max(80).default('api_requests'),
    units: z.number().int().positive().max(1000000),
});

subscriptionsRouter.post('/me/usage', requireAuth, async (req: AuthRequest, res, next) => {
    try{
        const parsed = usageSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: 'Invalid usage payload' });
            return;
        }

        const result = await recordUsage(req.userId!, parsed.data.metric, parsed.data.units);
        if (!result.allowed) {
            res.status(403).json({ error: result.reason });
            return;
        }

        res.status(201).json({ recorded: true });
    }  catch(err) {
        next(err);
    }
});

const planSchema = z.object({
    planId: z.enum(['starter', 'growth', 'scale']),
});

subscriptionsRouter.patch('/me/plan', requireAuth, async (req: AuthRequest, res, next) => {
    try {
        const parsed = planSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: 'Invalid planId' });
            return;
        }

        const updated = await changePlan(req.userId!, parsed.data.planId);
        if (!updated) {
            res.status(404).json({ error: 'Plan or subscription not found' });
            return;
        }

        res.json({ planId: parsed.data.planId });
    } catch (err) {
        next(err);
    }
});