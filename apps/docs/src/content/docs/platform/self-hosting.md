---
title: Self-hosting
description: Run the whole MeanTime stack on your own machine.
---

MeanTime is a pnpm monorepo: an API, a web app, a browser extension, and
this docs site.

## Prerequisites

- Node.js 20 or newer
- pnpm 9
- Postgres 16 and Redis 7, either through Docker Compose or installed
  yourself. Redis is optional; the API falls back to Postgres.

## 1. Install

```bash
pnpm install
```

The install step also runs `wxt prepare` for the extension.

## 2. Configure

Copy each example env file and adjust it:

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
cp apps/extension/.env.example apps/extension/.env
```

The defaults match the local Docker services. Change `JWT_SECRET`,
`LEASE_HMAC_SECRET`, `IP_HASH_SALT`, and `ADMIN_API_KEY` before you deploy
anywhere real. `ADMIN_API_KEY` and `REVIEW_API_KEY` take comma-separated keys,
one per person (`openssl rand -hex 24`); reviewer keys can moderate content
but cannot move money. Set `SHIPPING_ENCRYPTION_KEY` if you want members to be able
to claim physical rewards.

## 3. Start the services

```bash
docker compose up -d
```

This starts Postgres, Redis, a local S3 mock for task screenshots, and the
Laya moderation server.

:::note[Without Docker]
Run Postgres and Redis yourself and point `DATABASE_URL` and `REDIS_URL` at
them. `./infra/laya-host.sh` runs the real Laya server in a Python virtualenv
on port 8000. The first run downloads the model checkpoint, about 800 MB.
:::

For a fast offline setup, `docker compose --profile stub up -d` also starts
`infra/laya-stub` on port 8080. Set `LAYA_ENDPOINT=http://localhost:8080`.
The stub is a test double that speaks Laya's protocol; it isn't a real
classifier.

## 4. Create the database

```bash
pnpm db:migrate
pnpm db:seed      # a demo advertiser and campaigns
```

## 5. Run

```bash
pnpm dev
```

| App | URL |
|---|---|
| Web app | http://localhost:3000 |
| API | http://localhost:3001 |
| Docs | http://localhost:3000/docs |

The web dev server builds the docs and serves them under `/docs`, rebuilding
in about two seconds when you save a page; an open docs tab reloads itself.
To work on the docs alone, `pnpm --filter @meantime/docs dev` still serves
them at the root on http://localhost:3002.

In development, WXT builds the extension and opens a browser with it
loaded. For a production build, run
`pnpm --filter @meantime/extension build` and load
`apps/extension/.output/chrome-mv3` as an unpacked extension in Chrome.

## Checks

```bash
pnpm typecheck
pnpm build
pnpm test         # unit tests + extension tests (fake DOM)
pnpm test:browser # the ad widget in headless Chromium (needs a Playwright Chromium)
pnpm smoke        # end-to-end API run against a live API
pnpm db:check     # assert the ledger sums to zero
```

### Scheduled ledger check

The API reruns the `db:check` reconciliation itself, a minute after boot and
then every `LEDGER_CHECK_INTERVAL_MINUTES` (default 60; `0` turns it off).
When several API instances share a database, a Postgres advisory lock lets
only one of them run each round. If the books do not balance, the API logs at
`fatal`, writes a critical `ledger_unbalanced` fraud log, and emails
`OPS_ALERT_EMAIL` (needs SMTP), repeating once a day until they balance again.

You do not need a cron job for this. If you would rather run it from the
server's crontab, for example while the API is stopped, set
`LEDGER_CHECK_INTERVAL_MINUTES=0` and add a line such as:

```cron
15 * * * * cd /srv/meantime && pnpm db:check >> /var/log/meantime-ledger.log 2>&1 || echo "ledger unbalanced" | mail -s "MeanTime ledger" ops@example.com
```

`db:check` exits non-zero on an imbalance, so any cron-mail setup can alert on
it.
