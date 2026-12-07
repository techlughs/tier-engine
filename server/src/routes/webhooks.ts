import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { handleBillingEvent } from '../services/billingService.js';

export const webhooksRouter = Router();

const billingEventSchema = z.object({
    eventId: z.string().min(1),
    type: z.enum(['invoice.paid', 'invoice.payment_failed']),
    subscriptionId: z.string().uuid(),
    amountCents: z.number().int().nonnegative(),
    failureReason: z.string().optional(),
});

webhooksRouter.post('/billing', async (req, res, next) => {
    try {
        const providedSecret = req.header('x-webhook-secret') ?? '';
        const expectedBuf = Buffer.from(env.WEBHOOK_SECRET, 'utf8');
        const providedBuf = Buffer.from(providedSecret, 'utf8');

        if(
            expectedBuf.length !== providedBuf.length ||
            !crypto.timingSafeEqual(expectedBuf, providedBuf)
        ) {
            res.status(401).json({ error: 'Invalid webhook secret' });
            return;
        }

        const parsed = billingEventSchema.safeParse(req.body);
        if (!parsed.success) {
         res.status(400).json({ error: 'Invalid billing event payload' });
         return;
        }

        const outcome = await handleBillingEvent(parsed.data);
        res.status(outcome.duplicate ? 200 : 202).json(outcome);
    } catch (err) {
        next(err);
    }
});