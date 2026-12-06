import type { IncomingMessage } from "node:http";
import type { Plugin } from "vite";

/**
 * Gives the dev server the same host split as production (infra/Caddyfile):
 * the console lives on `admin.localhost:3000`, the site on `localhost:3000`.
 *
 *   admin.localhost:3000/         the console (src/router.tsx maps it to /admin)
 *   admin.localhost:3000/admin    -> admin.localhost:3000/  (old links)
 *   admin.localhost:3000/<page>   -> localhost:3000/<page>
 *   localhost:3000/admin          -> admin.localhost:3000/
 *
 * Browsers resolve every `*.localhost` name to the loopback address, and Vite
 * and the API's dev CORS rule already accept them, so no hosts-file edit is
 * needed. The split matters because localStorage is per origin: the operator
 * key stays off the origin that holds member sessions, as it does in
 * production.
 *
 * Only top-level page loads are redirected. Vite's module, style and HMR
 * requests (`/@vite/…`, `/src/…`, `/node_modules/…`) pass through on either
 * host. A request addressed by IP has no subdomain to move to, so
 * `127.0.0.1:3000/admin` keeps working where it is.
 */
const ADMIN_PREFIX = "admin.";

function isPageLoad(req: IncomingMessage): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const dest = req.headers["sec-fetch-dest"];
  if (typeof dest === "string") return dest === "document";
  return (req.headers.accept ?? "").includes("text/html");
}

function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

// The "operator session open until" flag (src/lib/operator-session.ts). In
// production it is a cookie on the parent domain; browsers will not set one
// for `localhost`, so locally the console posts it here and the site reads it
// back. It holds an expiry time only, never the key, and is per dev server.
const OPERATOR_FLAG_PATH = "/__operator-flag";
const FLAG_BODY_LIMIT = 256;

export function adminHostDev(): Plugin {
  let operatorUntil: number | null = null;
  return {
    name: "meantime-admin-host-dev",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if ((req.url ?? "").split("?")[0] !== OPERATOR_FLAG_PATH) return next();
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        if (req.method === "GET") {
          if (operatorUntil !== null && operatorUntil <= Date.now()) operatorUntil = null;
          res.end(JSON.stringify({ until: operatorUntil }));
          return;
        }
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end("{}");
          return;
        }
        let raw = "";
        req.on("data", (chunk: Buffer) => {
          raw += chunk.toString("utf8");
          if (raw.length > FLAG_BODY_LIMIT) req.destroy();
        });
        req.on("end", () => {
          try {
            const body: unknown = JSON.parse(raw);
            const until = body && typeof body === "object" ? (body as { until?: unknown }).until : null;
            operatorUntil = typeof until === "number" && until > Date.now() ? until : null;
            res.end("{}");
          } catch {
            res.statusCode = 400;
            res.end("{}");
          }
        });
      });
      server.middlewares.use((req, res, next) => {
        const host = req.headers.host;
        if (!host || !isPageLoad(req)) return next();
        const url = req.url ?? "/";
        const pathname = url.split("?")[0] ?? "/";
        const hostname = host.replace(/:\d+$/, "");
        let location: string | null = null;

        const query = url.slice(pathname.length);

        if (hostname.startsWith(ADMIN_PREFIX)) {
          if (isAdminPath(pathname)) location = `/${query}`;
          else if (pathname !== "/") location = `http://${host.slice(ADMIN_PREFIX.length)}${url}`;
        } else if (hostname === "localhost" && isAdminPath(pathname)) {
          location = `http://${ADMIN_PREFIX}${host}/${query}`;
        }

        if (!location) return next();
        res.statusCode = 302;
        res.setHeader("Location", location);
        res.end();
      });
    },
  };
}
