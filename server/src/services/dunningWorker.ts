import { pool } from '../db/pool.js';

const MAX_DUNNING_RETRIES = 3;

export class DunningWorker {
    private timer: NodeJS.Timeout | null = null;

    start(): void {
        if (this.timer) return;
        this.timer = setInterval(() => {
            void this.processDueSubscriptions();
        }, 5000);
    }

    stop(): void {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }

    async processDueSubscriptions(): Promise<number> {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');

            const due = await client.query<{ id: string; dunning_attempts: number }>(
                `SELECT id, dunning_attempts
                FROM subscriptions
                WHERE status = 'past_due' AND next_dunning_at <= NOW()
                FOR UPDATE SKIP LOCKED
                LIMIT 20`
            );

            for (const row of due.rows) {
                const nextAttempt = row.dunning_attempts + 1;
                if (nextAttempt >= MAX_DUNNING_RETRIES) {
                    await client.query(
                        `UPDATE subscriptions
                        SET status = 'canceled',
                        dunning_attempts = $2,
                        next_dunning_at = NULL,
                        updated_at = NOW()
                        WHERE id = $1`,
                       [row.id, nextAttempt]
                    );
                } else {
                    await client.query(
                        `UPDATE subscriptions
                        SET dunning_attempts = $2,
                           next_dunning_at = NOW() + INTERVAL '24 hours',
                           updated_at = NOW()
                           WHERE id = $1`,
                           [row.id, nextAttempt]
                    );
                }
            }

            await client.query('COMMIT');
            return due.rows.length;
        } catch (err) {
            await client.query('ROLLBACK');
            throw err;
        } finally {
            client.release()
        }
    }
}
