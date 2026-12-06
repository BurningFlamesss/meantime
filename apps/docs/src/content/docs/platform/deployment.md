---
title: Deployment
description: Serve the app, the API, and these docs from meantime.tech.
---

Production runs on one apex domain with three subdomains:

| Host | Serves | Process |
|---|---|---|
| `meantime.tech` | Web app | `pnpm --filter @meantime/web start` on port 3000 |
| `api.meantime.tech` | API | `pnpm --filter @meantime/api start` on port 3001 |
| `docs.meantime.tech` | These docs | Static files from `apps/docs/dist` |
| `admin.meantime.tech` | Admin console | The same web process; only `/admin` is served |

## 1. DNS

Point all four names at your server: an `A` record (and `AAAA` for IPv6)
for `meantime.tech`, plus `api`, `docs` and `admin`, either as their own `A`
records or as `CNAME`s to the apex.

## 2. Build

```bash
pnpm install
pnpm build
```

`pnpm build` builds the shared package first, then the API, the web app, the
extension, and the docs. Production builds are in production mode unless you
set a mode variable. See [Dev and production modes](../modes/).

## 3. Configure the API

In `apps/api/.env`:

```bash
APP_MODE=production
WEB_ORIGIN=https://meantime.tech
TRUST_PROXY=1
EXTENSION_ORIGINS=chrome-extension://<your store extension id>
```

`APP_MODE` defaults to `development`, so a server that leaves it out runs with
local CORS and the dev testing aids. Always set it.

`TRUST_PROXY=1` tells the API there is one reverse proxy in front of it.
Without it, every visitor looks like the proxy, and rate limits and fraud
checks stop working.

`EXTENSION_ORIGINS` lists the extension ids whose pages may call the API
from a browser (comma-separated `chrome-extension://` origins). In
production no other extension origin passes CORS; left empty, the API warns
at start and accepts none.

Generate each secret separately; the three must differ:

```bash
openssl rand -base64 48   # run once each for JWT_SECRET, LEASE_HMAC_SECRET, IP_HASH_SALT
openssl rand -base64 32   # one per operator key in ADMIN_API_KEY / REVIEW_API_KEY
openssl rand -base64 32   # MFA_ENCRYPTION_KEY
```

`ADMIN_API_KEY` is comma-separated, one key per person; give moderators a
`REVIEW_API_KEY` instead. Configure SMTP (`SMTP_HOST`, `SMTP_PORT`,
`SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) so verification emails are sent.
Also set:

- `OPS_ALERT_EMAIL`: where the scheduled ledger check sends an alert if the
  books stop balancing (see [Self-hosting](../self-hosting/#scheduled-ledger-check)).
  It runs inside the API, so no cron job is needed. The same address hears
  when Laya stops answering: three failed classifier calls in a row send an
  alert, a reminder follows once a day while it stays down, and the API log
  notes the recovery. Submissions keep waiting for an admin meanwhile.
- `MFA_ENCRYPTION_KEY`: 32 random bytes, base64. It seals the
  authenticator-app secrets of operators, members and advertisers
  (AES-256-GCM). Production refuses to start without it, because the admin
  console needs two-step sign-in. Keep it apart from the other secrets:
  changing it voids every enrolment.
- `SHIPPING_ENCRYPTION_KEY`: 32 random bytes, base64 (`openssl rand -base64
  32`). It seals merch shipping addresses. Without it, physical reward claims
  are refused. Changing it makes open claims' addresses unreadable, so finish
  pending merch claims first.
- `FUNDING_INSTRUCTIONS`: the bank details advertisers see with their top-up
  reference. Write `\n` for a line break.

### GeoIP

Geo targeting and the coarse geo cluster come from DB-IP's free Lite
databases (country and ASN), read on the API host. No visitor address is ever
sent to a lookup service. Fetch them once, then monthly, since DB-IP
publishes a new file each month:

```bash
pnpm geoip:update                                  # writes apps/api/data/geoip/
pnpm geoip:update --dir /var/lib/meantime/geoip    # or a folder of your choice
```

The download carries no account, key or user data. The API finds the files
in `apps/api/data/geoip/` by itself; with `--dir`, point `GEOIP_DB_PATH` and
`GEOIP_ASN_DB_PATH` at them. It notices a changed file within 12 hours, so the
monthly update needs no restart. A cron entry for the 3rd of each month:

```bash
15 4 3 * * cd /srv/meantime && pnpm geoip:update >> /var/log/meantime-geoip.log 2>&1
```

Without the files every visitor resolves to `XX-UNKNOWN`, geo-targeted
campaigns reach nobody, and a production start logs a warning. The databases
are CC BY 4.0: keep the "IP Geolocation by DB-IP" credit that the
[privacy page](../privacy/) carries.

### Payment rails (optional)

Bank transfer is always offered. Card and Nepal QR appear in the advertiser
funds form only once they are configured.

**Card (Stripe Checkout).** Set `STRIPE_SECRET_KEY` (an `sk_` key, or a
restricted `rk_` key with write access to Checkout Sessions) and
`STRIPE_WEBHOOK_SECRET`. In the Stripe dashboard, add a webhook endpoint at
`https://api.<your-domain>/webhooks/stripe` listening for
`checkout.session.completed`, `checkout.session.async_payment_succeeded`,
`checkout.session.async_payment_failed` and `checkout.session.expired`, and
copy its `whsec_` signing secret. Only that signed webhook credits a balance.
To pass the card fee on, set `STRIPE_FEE_BPS` and `STRIPE_FEE_FIXED_CENTS`
(`290` and `30` for 2.9% + $0.30); check that surcharging cards is allowed
where you and your advertisers are. Stripe needs a business registered in a
country it supports.

**Nepal QR.** No merchant account is needed: export the static QR from your
eSewa, Khalti or Fonepay bank app, save it as
`apps/web/public/funding/qr.png` (or host it at an `https://` URL), and set:

```bash
NEPAL_QR_IMAGE_URL=/funding/qr.png
NEPAL_QR_INSTRUCTIONS="Scan with eSewa, Khalti or any Fonepay bank app.\nPut your MT- reference in the remarks."
NPR_PER_USD=136.25
```

The rupee amount of each request is fixed at `NPR_PER_USD` when it opens, so
update the rate as it moves. An admin confirms each payment against the wallet
statement in the live queue. A personal wallet QR may not be allowed for
business payments under the wallet's terms; switch to a merchant QR once you
have one. The same rate shows admins the rupee amount for eSewa and Khalti
payouts.

### Production checks

With `APP_MODE=production` the API checks its settings before it touches the
database. These stop it, with a message that names each setting (never its
value):

| Refused | Why |
|---|---|
| `WEB_ORIGIN` not an `https://` origin, or a local host | CORS and email links would point at the wrong site. |
| `TRUST_PROXY` below 1 | Every visitor would share the proxy's address. |
| An `EXTENSION_ORIGINS` entry that is not `chrome-extension://` plus a 32-letter id | A typo would silently lock the extension out. |
| `JWT_SECRET`, `LEASE_HMAC_SECRET` or `IP_HASH_SALT` under 32 characters, a placeholder from `.env.example`, or two of them equal | A guessable or shared secret forges sessions or leases. |
| `ADMIN_API_KEY` empty, or any operator key a placeholder | Fund top-ups, payouts and every moderation decision wait for an admin. |
| `MFA_ENCRYPTION_KEY` missing | The admin console needs two-step sign-in, and authenticator secrets are sealed with it. |
| `SMTP_USER` or `SMTP_PASS` missing | Production never prints email links, so nobody could verify an address. |
| `SMTP_SECURE=true` on port 587, or `SMTP_SECURE=false` on port 465 | The mailer never connects and every email fails in the background. Use 465 with `true`, or 587 with `false`. |

These start the API but log a `production:` warning, because a feature is off:
Stripe half-configured or in test mode, no `OPS_ALERT_EMAIL`, the ledger check
disabled, no `SHIPPING_ENCRYPTION_KEY`, no GeoIP database, `LAYA_ENABLED=false`,
or the default `postgres:postgres` database password.

The same checks run for `pnpm db:migrate` and `pnpm db:check`, which load the
same environment, so a bad file fails before the first migration.

## 4. Release

Run these in order on every deploy:

```bash
pnpm install --frozen-lockfile
pnpm build          # shared first; production start needs its dist/
pnpm db:migrate     # forward-only; take a database backup first
# then restart the API and the web process
```

### Run under a supervisor

Both processes exit non-zero when they cannot start, so a supervisor should
restart them. A systemd unit for the API, assuming the checkout is at
`/srv/meantime` and runs as a `meantime` user:

```ini
# /etc/systemd/system/meantime-api.service
[Unit]
Description=MeanTime API
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
User=meantime
WorkingDirectory=/srv/meantime/apps/api
Environment=NODE_ENV=production
ExecStart=/usr/bin/node dist/index.js
Restart=on-failure
RestartSec=5
# The API drains open requests for up to 10 s after SIGTERM.
TimeoutStopSec=15

[Install]
WantedBy=multi-user.target
```

The API reads `apps/api/.env` from its working directory, so keep that file
readable only by the service user (`chmod 600`). The web unit is the same with
`WorkingDirectory=/srv/meantime/apps/web` and
`ExecStart=/srv/meantime/apps/web/node_modules/.bin/srvx serve --prod --entry dist/server/server.js --static ../client --port 3000`.
`node_modules/.bin/srvx` is a shell launcher, so run it directly rather than
through `node`. The `--static` path is relative to the server entry, not the
working directory.

### Health checks

| Path | Answers | Use |
|---|---|---|
| `GET /health` | `200` while the process runs | Liveness. |
| `GET /health/ready` | `200` when Postgres answers within 2 s, `503` otherwise | Readiness, load balancers, uptime monitors. |

`/health/ready` also reports `redis: "up" | "down"`. Redis is optional, since
the API falls back to the database, so a Redis outage never fails the probe.
Rate limits are shared across instances through Redis while it is up and
fall back to per-process counters when it is down, so during an outage each
instance enforces its own limit. Alert on it separately if you run more than
one instance.

### Shutdown

On `SIGTERM` or `SIGINT` the API stops accepting connections, stops the
scheduled ledger check, lets open requests finish, then closes the database
pool and Redis. If a request is still running after 10 seconds it exits with
code 1 anyway.

## 5. Reverse proxy

`infra/Caddyfile` routes the four hosts and gets TLS certificates
automatically:

```bash
MEANTIME_ROOT=/srv/meantime caddy run --config infra/Caddyfile
```

Set `MEANTIME_ROOT` to wherever the repository is checked out. It defaults
to `/srv/meantime`. Check an edited file with
`caddy validate --config infra/Caddyfile` before reloading.

Every host gets the same security headers:

- `Strict-Transport-Security: max-age=31536000; includeSubDomains`. It leaves
  out `preload`, because the preload list is hard to leave; add it
  deliberately once the domain is settled.
- `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: strict-origin-when-cross-origin`.
- `X-Frame-Options: DENY` and `frame-ancestors 'none'`: no page is meant to be
  framed.
- A `Permissions-Policy` that turns off the camera, microphone, geolocation,
  payment and USB.
- The `Server` header is removed.

Hashed build assets (`/assets/<name>-<hash>.js|css|woff2`) are cached for a
year. Unhashed files from `apps/web/public` are not.

## Rotating secrets

Each secret has one current value: the API keeps no previous key to fall back
on, so a rotation is a cut-over. Generate new values with
`openssl rand -base64 48` (and `openssl rand -base64 32` for the shipping
key), keep `JWT_SECRET`, `LEASE_HMAC_SECRET` and `IP_HASH_SALT` different from
each other (the production check refuses to start otherwise), then restart the
API. What to expect:

- **`JWT_SECRET`**: access tokens and password-reset links issued before the
  restart stop working. The web app and the extension refresh with their
  stored refresh token, so members stay signed in; a reset link has to be
  requested again. Refresh tokens do not depend on this secret. To sign
  everyone out as well, revoke the member and advertiser sessions in the
  database: `UPDATE auth_sessions SET revoked_at = now() WHERE revoked_at IS
  NULL;` and the same for `advertiser_sessions`.
- **`LEASE_HMAC_SECRET`**: ad leases handed out in the last 12 hours stop
  verifying, so views on them earn nothing. Extensions drop them and fetch new
  ones. Rotate at a quiet hour.
- **`IP_HASH_SALT`**: new IP hashes no longer match old ones, so referral and
  shared-signup checks lose their history. Rotate only if the salt leaked.
- **`SHIPPING_ENCRYPTION_KEY`**: addresses sealed with the old key cannot be
  opened. Ship or reveal every open merch claim first.
- **`MFA_ENCRYPTION_KEY`**: every authenticator secret sealed with the old
  key becomes unreadable, so app codes stop working for every operator,
  member and advertiser with two-step sign-in. Recovery codes are hashed, not
  sealed, and still work once each. Plan it: reset each operator key with
  `pnpm --filter @meantime/api mfa:reset <keyId>` so it enrols afresh on its
  next sign-in, and expect members to use a recovery code (then turn two-step
  off and on again) or ask an admin for a reset. Rotate only if the key
  leaked.
- **`ADMIN_API_KEY` / `REVIEW_API_KEY`**: both are comma lists. Add the new
  key, restart, hand it over, then remove the old key and restart again. A new
  key is a new key id, so its first sign-in enrols a new authenticator. To
  lock someone out, remove their key alone: their open sessions stop working
  at once, because every request checks that the key is still listed.
- **`STRIPE_WEBHOOK_SECRET`**: roll the signing secret in the Stripe dashboard
  with an overlap period and set the new value before the overlap ends. The
  webhook accepts any valid signature in the header, so nothing is missed.
- **`STRIPE_SECRET_KEY`, `SMTP_PASS`, `S3_SECRET_KEY`**: create the new
  credential at the provider, deploy it, check that a top-up, an email and a
  task-proof upload work, then revoke the old one.

After any rotation, check `/health` and the admin console's reserve panel.

## Docs build settings

The docs site reads two optional variables at build time:

| Variable | Default | Purpose |
|---|---|---|
| `DOCS_SITE` | `https://docs.meantime.tech` | Canonical URL for links and the sitemap. |
| `DOCS_APP_URL` | `https://meantime.tech` | The "Open the MeanTime app" link in the header. |

The web app links here through `VITE_DOCS_URL`, which defaults to
`https://docs.meantime.tech` in production.

## The admin subdomain

`admin.meantime.tech` is not a separate build. Caddy proxies it to the same
web process and keeps it to the console:

- `/` is the console, with its sections as `/?section=payouts` and so on.
  The web router maps the admin host's root to its `/admin` route
  (`apps/web/src/router.tsx`), so the address never repeats "admin". Any
  other page redirects to the same path on `meantime.tech`; only the console,
  its assets and brand files are served. An old `/admin` link redirects to `/`.
- `meantime.tech/admin` redirects to the subdomain's root, so the operator session
  lives in the admin origin's storage, never next to member sessions.
- Responses carry `X-Robots-Tag: noindex, nofollow`.
- The page calls `api.meantime.tech`, the same API as the main site; CORS
  already accepts `meantime.tech` subdomains.

On that host the console gets its own navbar with no member links: section
links (a review key sees only content moderation), a countdown, **Lock** and
a **Site** link back through `VITE_SITE_URL`, which defaults to
`https://meantime.tech`.

### Operator sessions

An operator signs in with their key and a 6-digit code from an authenticator
app (or one of their recovery codes). The API answers with an **8-hour
operator session**, and that token is all the console keeps: the key is sent
only during sign-in and never stored. When the session ends, when the
operator selects **Lock** (which revokes it on the API), or when the API
answers `401`, the console asks for the key and a code again. While a session
is open the main site's workspace menu shows **Admin console**; otherwise the
site never links to the console.

- **First sign-in enrols.** A key with no authenticator yet shows a QR code
  to scan, then 10 recovery codes to keep offline. This is trust on first
  use: whoever signs in first with a key owns its second factor. Hand each
  key to its owner over a private channel and have them sign in at once;
  `OPS_ALERT_EMAIL` is told about every enrolment, and the audit log records
  it as `operator_mfa_enrolled`.
- **Lost authenticator.** An operator signs in with a recovery code. With
  none left, another admin resets the key from the console's **Authenticator
  reset** panel, or someone with shell access on the API host runs:

  ```bash
  pnpm --filter @meantime/api mfa:reset            # list keys and their state
  pnpm --filter @meantime/api mfa:reset <keyId>    # reset one key
  ```

  Both end the key's sessions; its next sign-in enrols a new app. The same
  panel resets a member or advertiser who lost their phone and their recovery
  codes. Confirm who is asking before you do: it turns two-step sign-in off.
- **Revoking a person.** Remove their key from `ADMIN_API_KEY` /
  `REVIEW_API_KEY` and restart. Their sessions stop working at once.
- The session token lives in the admin origin's `localStorage`. The main site
  learns that a session is open from the `mt_operator_until` cookie
  (`Domain=meantime.tech`, `Secure`), which holds only the expiry time.

Scripts that act as an operator (`pnpm smoke`, the verification-layer test)
sign in the same way through `scripts/operator-session.mjs`. Give them
`ADMIN_SESSION` (a token from a console sign-in), or the key with
`ADMIN_TOTP_SECRET` (the key's base32 secret) or `ADMIN_TOTP_FILE` (a file
holding it). Against a key with no authenticator yet, the helper enrols one
only when `ADMIN_TOTP_FILE` is set and writes the secret there (mode 600);
never point it at a production key you mean to use from a phone.

Fund requests paid by QR or bank transfer show a statement checklist (the
amount, the reference or the payer's transaction ID, not already credited
against another request, the statement line's ID) and a **Credit $X to
{company}** button. Rejecting one needs a note, because the advertiser sees
it.

Locally the web dev server makes the same split (`apps/web/admin-host-dev.ts`):
the console is at `http://admin.localhost:3000/`, `localhost:3000/admin` and
`admin.localhost:3000/admin` redirect there, and any other page on the admin host goes back to
`localhost:3000`. Browsers resolve `*.localhost` to loopback, so no hosts-file
edit is needed. Browsers don't share cookies between `localhost` and
`admin.localhost`, so the dev server's `/__operator-flag` endpoint carries
the session's expiry (never the key) for the main site's menu. Only full page
loads are redirected, so link to the console
with a plain `<a href={adminUrl()}>`, not a router `<Link>`.

## The extension

`pnpm --filter @meantime/extension build` writes a production build that
talks to `https://api.meantime.tech`. `pnpm --filter @meantime/extension zip`
packages it for the Chrome Web Store.

A production build is pinned to that API. Its manifest grants only
`https://api.meantime.tech`, with no localhost host permission or CSP entry,
and the popup hides the development **Server settings** field. To build for
another deployment, set `WXT_API_BASE` and `WXT_WEB_BASE` at build time; the
manifest adds those origins. `WXT_APP_MODE=development` brings the localhost
grants and the server field back for local testing. The field accepts only
an origin the build grants (`http://localhost:3001`, not `127.0.0.1` or the
web port), and a saved URL the build no longer grants falls back to the
default, since the CSP would block it before any request is sent.

:::note
The API's CORS policy accepts `https://meantime.tech`, any
`*.meantime.tech` subdomain, and the extension.
:::
