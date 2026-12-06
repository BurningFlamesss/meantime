---
title: Dev and production modes
description: What changes between a development build and a production build.
---

The web app, the extension, and the API each run in **development** or
**production** mode. Development adds testing aids. Production removes them,
so a visitor never sees sample figures, simulation badges, or placeholder
earnings.

## Choosing a mode

| App | Variable | When unset |
|---|---|---|
| Web app | `VITE_APP_MODE` | `vite dev` is development, `vite build` is production. |
| Extension | `WXT_APP_MODE` | `wxt` is development, `wxt build` is production. Load a local unpacked build with `pnpm --filter @meantime/extension build:dev`: a plain `build` only reaches `api.meantime.tech`, so sign-in fails against a local API. |
| API | `APP_MODE` | Development. |

Set the variable to `development` or `production` to override the default,
for example to try a production build locally.

:::caution
The API defaults to development, so a deploy must set `APP_MODE=production`.
In production the API refuses to start with a development-shaped
configuration: a local or plain-http `WEB_ORIGIN`, `TRUST_PROXY=0`, short,
placeholder or shared secrets, no `ADMIN_API_KEY`, or no SMTP account. See
[Production checks](../deployment/#production-checks).
:::

## What development adds

**Web app**

- A **Dev mode** label on the dashboard.
- Simulator badges (**Simulation · dev**, **Simulated response**) and a
  preview wallet for guests.
- An **Example campaign** in Advertiser analytics, with sample data.
- A sample organic-reach chart on the Insights contributor view.
- A shortcut to the admin console on the home page. Production shows a
  link to these docs instead.
- The dev server's `/__operator-flag` endpoint, which tells the main site
  that an operator session is open on `admin.localhost`. It holds only the
  expiry time, in memory, and is shared by everyone using that dev server.
  Production uses the `mt_operator_until` cookie instead.

**Extension**

- Diagnostic messages in the page console, such as why an ad was skipped.
  Production builds keep the host page's console quiet.
- Host permissions for `localhost:3001` and `localhost:3000`, and not the
  live API: a development build cannot be left pointing at a server that is
  not running. A production build's manifest grants only
  `https://api.meantime.tech`. Either adds any origin set in `WXT_API_BASE` /
  `WXT_WEB_BASE` at build time.
- A **Server** field in the popup for pointing the extension at another API.
  Production builds hide it and always use their built-in API.

**API**

- With no SMTP account configured, verification and password-reset links
  are printed to the API console so you can follow them. In production
  they're never printed, because a single-use token in a log is a
  credential at rest. Configure SMTP instead.
- With SMTP configured, mail to a reserved test domain (`example.com`,
  `.test`, `.invalid`, `.localhost`) is still printed rather than sent, so
  test sign-ups don't bounce off the real mail account. Production sends to
  every address.
- CORS accepts local dev servers (`localhost`, `127.0.0.1`, and
  `*.localhost`). Production accepts only `WEB_ORIGIN`, `meantime.tech` and
  its subdomains, and the extension.

## Where each app finds the others

| Variable | Development default | Production default |
|---|---|---|
| `VITE_API_BASE` | `http://localhost:3001` | The `api.` subdomain of the site's host (`admin.` and `www.` map to the apex's) |
| `VITE_DOCS_URL` | `/docs` on the web dev server | `https://docs.meantime.tech` |
| `VITE_ADMIN_URL` | `/admin`, which the dev server redirects to `admin.localhost:<port>/` | `https://admin.meantime.tech` |
| `VITE_SITE_URL` | The current origin | `https://meantime.tech` |
| `WXT_API_BASE` | `http://localhost:3001` | `https://api.meantime.tech` |
| `WXT_WEB_BASE` | `http://localhost:3000` | `https://meantime.tech` |
| `WEB_ORIGIN` (API) | `http://localhost:3000` | Set it to `https://meantime.tech` |

:::caution
To point the extension at a different API origin, set `WXT_API_BASE` when
you build. `apps/extension/wxt.config.ts` adds that origin to
`host_permissions` and `connect-src`; the browser blocks requests to any
other origin.
:::
