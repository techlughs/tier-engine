# TierEngine

Full-stack SaaS subscription management, usage metering, and dunning automation platform built with React, TypeScript, Express, and PostgreSQL.

![Subscription Overview & Usage Metering](docs/overview.png)
![Invoice Ledger & Webhook Dunning Logs](docs/billing.png)

## Why I Built This

Modern SaaS pricing rarely fits flat monthly tiers—teams need real-time metered usage tracking, accurate overage calculations, and resilient payment recovery when renewals fail. I built TierEngine to model the core backend primitives behind subscription billing engines: idempotent webhook ingestion, cycle-scoped usage aggregation, and concurrency-safe dunning state transitions without relying on third-party billing wrappers.

## Architecture & Engineering Decisions

- **Cycle Usage & Overage Engine**: Aggregates metered usage events within the active 30-day billing window and calculates base tier fees plus KES overage charges dynamically.
- **Idempotent Billing Webhooks**: Verifies webhook secrets using constant-time buffer comparison (`crypto.timingSafeEqual`) and deduplicates external invoice events via unique constraints on `external_event_id`.
- **Concurrent Dunning Worker**: Transitions subscriptions across `active`, `past_due`, and `canceled` states using PostgreSQL row-level locking (`FOR UPDATE SKIP LOCKED`).
- **Typed Full-Stack Monorepo**: Shared TypeScript build pipeline across the React + Vite frontend and Express + PostgreSQL backend with automated Vitest integration tests.

## Local Setup

```powershell
docker compose up -d
npm install
npm run migrate
npm run dev
npm run dev:client
```