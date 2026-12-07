import { app } from './app.js';
import { env } from './config/env.js';
import { pool } from './db/pool.js';
import { DunningWorker } from './services/dunningWorker.js';

const dunningWorker = new DunningWorker();

const server = app.listen(env.PORT, () =>{
    console.log(`TierEngine API listening on port ${env.PORT}`);
    dunningWorker.start();
});

async function shutdown(signal: string) {
    console.log(`Received ${signal}, shutting down...`);
    dunningWorker.stop();
    server.close(async () => {
        await pool.end();
        process.exit(0);
    });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));