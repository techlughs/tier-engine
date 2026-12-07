import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
    PORT: z.coerce.number().int().positive().default(5000),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(16),
    WEBHOOK_SECRET: z.string().min(16),
    CLIENT_ORIGIN: z.string().url().default('http://localhost:5173'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
    console.error('Invalid server environment:', parsed.error.flatten().fieldErrors);
    process.exit(1);
}

export const env = parsed.data;