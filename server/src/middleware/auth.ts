import type { NextFunction, Request, Response } from "express";
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';


export interface AuthRequest extends Request {
    userId?: string;
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
    const header = req.header('authorization');
    if (!header || !header.startsWith('Bearer')) {
        res.status(401).json({ error: 'Missing bearer token' });
        return;
    }

    const token = header.slice(7);
    try{
        const payload = jwt.verify(token, env.JWT_SECRET) as { sub: string };
        req.userId = payload.sub;
        next();
    } catch {
        res.status(401).json({ error: 'Invalid or expired token' })
    }
}