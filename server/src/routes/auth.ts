import bcrypt from 'bcryptjs';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js'

export const authRouter = Router();

const registerSchema = z.object({
    email: z.string().email(),
    password: z.string().min(8),
    orgName: z.string().min(2).max(120),
    planId: z.enum(['starter', 'growth', 'scale']).default('starter'),
});

const loginSchema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
});

authRouter.post('/register', async (req, res, next) => {
 try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
        return;
    }

    const { email, password, orgName, planId } = parsed.data;
    const passwordHash = await bcrypt.hash(password, 10);

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const userRes = await client.query<{ id: string }>(
            `INSERT INTO users (email, password_hash, org_name)
            VALUES ($1, $2, $3)
            ON CONFLICT (email) DO NOTHING
            RETURNING id`,
            [email.toLowerCase(), passwordHash, orgName]
        );

        const user = userRes.rows[0];
        if (!user) {
            await client.query('ROLLBACK');
            res.status(409).json({ error: 'Email already registered' });
            return;
        }

        await client.query(
            'INSERT INTO subscriptions (user_id, plan_id) VALUES ($1, $2)',
            [user.id, planId]
        );

        await client.query('COMMIT');
        const token = jwt.sign({ sub: user.id }, env.JWT_SECRET, { expiresIn: '7d' });
        res.status(201).json({ token, user: { id: user.id, email, orgName } });
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
 } catch (err) {
    next(err);
 }
});

authRouter.post('/login', async (req, res, next) => {
    try {
        const parsed = loginSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: 'Invalid credentials format' });
            return;
        }

        const { email, password } = parsed.data;
        const userRes = await pool.query<{
            id: string;
            email: string;
            org_name: string;
            password_hash: string;
        }>(`SELECT id, email, org_name, password_hash FROM users WHERE email = $1`, [
            email.toLowerCase()
        ]);
        const user = userRes.rows[0];
        if (!user || !(await bcrypt.compare(password, user.password_hash))){
            res.status(401).json({ error: 'Invalid email or password' });
            return;
        }

        const token = jwt.sign({ sub: user.id }, env.JWT_SECRET, { expiresIn: '7d' });
        res.json({ token, user: { id: user.id, email: user.email, orgName: user.org_name} });
    } catch (err) {
        next(err);
    }
})