import Fastify from "fastify";
import cors from "@fastify/cors";
import compress from "@fastify/compress";
import { sql } from "drizzle-orm";
import { loadEnv, productionIssues } from "./env.js";
import { buildContext, registerContext } from "./context.js";
import { useSharedRateLimitStore } from "./rate-limit.js";
import { authRoutes, adsRoutes } from "./routes/auth-ads.js";
import { telemetryRoutes } from "./routes/telemetry.js";
import { userRoutes, advertiserRoutes } from "./routes/users-advertisers.js";
import { advertiserListRoutes } from "./routes/advertiser-list.js";
import { advertiserAuthRoutes } from "./routes/advertiser-auth.js";
import { advertiserFundRoutes } from "./routes/advertiser-funds.js";
import { notificationRoutes } from "./routes/notifications.js";
import { adminRoutes } from "./routes/admin.js";
import { mfaRoutes } from "./routes/mfa.js";
import { growthRoutes } from "./routes/growth.js";
import { intelligenceRoutes } from "./routes/intelligence.js";
import { experienceRoutes } from "./routes/experience.js";
import { publicRoutes } from "./routes/public.js";
import { startLedgerCheck } from "./ledger-check.js";
import { startModerationAlerts } from "./moderation-alerts.js";
import { startGeoIp } from "./geo.js";

async function main(): Promise<void> {
  const env = loadEnv();
  const ctx = buildContext(env);
  useSharedRateLimitStore(ctx.redis, env.IP_HASH_SALT);

  const app = Fastify({
    // Bound request bodies explicitly. The limit applies to the *decompressed*
    // received bytes, so a compressed telemetry batch cannot balloon past it
    // (zip-bomb guard). A telemetry batch of 50 events at the schema's field
    // maxima is well under 1 MiB; larger blobs are noise, not legitimate
    // traffic.
    bodyLimit: 1_048_576,
    // req.ip resolves to the client, not the reverse proxy, only when the
    // proxy hops are declared (see TRUST_PROXY in env.ts). The function form
    // is what Fastify builds from a hop count; with 0 it trusts no hop, so
    // req.ip stays the socket address.
    trustProxy: (_address: string, hop: number) => hop < env.TRUST_PROXY,
    logger: {
      level: env.LOG_LEVEL,
      // The raw IP is available to handlers via req.ip but must never reach
      // logs. Authorization/cookie headers are redacted too.
      redact: {
        paths: [
          "req.remoteAddress",
          "req.remotePort",
          "req.headers.authorization",
          "req.headers.cookie",
        ],
        censor: "[redacted]",
      },
    },
  });
  registerContext(app, ctx);
  for (const warning of productionIssues(env).warnings) app.log.warn(`production: ${warning}`);
  // Runs after in-flight requests finish, so no handler loses its pool.
  app.addHook("onClose", async () => {
    // quit() waits for a reply, which a Redis that never connected (it is
    // optional and lazy) would never send; drop that socket instead.
    const redisDone = ctx.redis.status === "ready" ? ctx.redis.quit() : Promise.resolve(ctx.redis.disconnect());
    await Promise.allSettled([ctx.db.$client.end(), redisDone]);
  });

  // Set before any route: a route takes the error handler in force when it
  // is built, and an `await app.register(...)` inside a route module (the
  // Stripe webhook's raw-body scope) builds the routes queued so far at once.
  // Set later, those routes would answer a ZodError with a 500.
  app.setErrorHandler((err: Error, req, reply) => {
    const requestId = req.id;
    if (err.name === "ZodError") {
      return reply.code(400).send({ error: "validation_failed", issues: err.message, requestId });
    }
    app.log.error({ err, requestId });
    return reply.code(500).send({ error: "internal_error", requestId });
  });

  // Money columns are Postgres bigints. JSON has no bigint type, and the web
  // client types these fields as decimal strings so it never loses precision,
  // so serialize every bigint as a string instead of throwing.
  app.setReplySerializer((payload) =>
    JSON.stringify(payload, (_key, value) =>
      typeof value === "bigint" ? value.toString() : value,
    ),
  );

  // Accept both loopback spellings in local development: a page served from
  // 127.0.0.1 is a different origin than localhost and would otherwise fail
  // every API call even though both reach the same server.
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      const allowed =
        origin === env.WEB_ORIGIN ||
        // Local dev servers (web :3000, docs.localhost :3002) only outside
        // production, so a deployed API never trusts a page on the visitor's
        // own machine.
        (env.APP_MODE !== "production" &&
          /^http:\/\/(localhost|127\.0\.0\.1|[a-z0-9-]+\.localhost):\d+$/.test(origin)) ||
        // The production app and its docs subdomain share the meantime.tech apex.
        /^https:\/\/([a-z0-9-]+\.)?meantime\.tech$/.test(origin) ||
        // Production names its store extension ids; any other extension's
        // pages could otherwise call the API with a member's credentials.
        (origin.startsWith("chrome-extension://") &&
          (env.APP_MODE !== "production" || env.EXTENSION_ORIGINS.includes(origin)));
      cb(null, allowed);
    },
    credentials: true,
  });
  await app.register(compress, { encodings: ["br", "gzip", "deflate"] });

  // Liveness: the process answers. Cheap enough for a tight probe interval.
  app.get("/health", async () => ({ ok: true, service: "meantime-api" }));
  // Readiness: Postgres answers. Redis is optional (callers fall back to the
  // database), so it is reported but never fails the probe.
  app.get("/health/ready", async (_req, reply) => {
    const database = await withTimeout(ctx.db.execute(sql`select 1`), READY_TIMEOUT_MS);
    const redis = await withTimeout(ctx.redis.ping(), READY_TIMEOUT_MS);
    const body = { ok: database, service: "meantime-api", database: database ? "up" : "down", redis: redis ? "up" : "down" };
    return reply.code(database ? 200 : 503).send(body);
  });

  await authRoutes(app, ctx);
  await adsRoutes(app, ctx);
  await telemetryRoutes(app, ctx);
  await userRoutes(app, ctx);
  await advertiserAuthRoutes(app, ctx);
  await advertiserRoutes(app, ctx);
  await advertiserListRoutes(app, ctx);
  await advertiserFundRoutes(app, ctx);
  await notificationRoutes(app, ctx);
  await growthRoutes(app, ctx);
  await intelligenceRoutes(app, ctx);
  await adminRoutes(app, ctx);
  await mfaRoutes(app, ctx);
  await experienceRoutes(app, ctx);
  await publicRoutes(app, ctx);

  // Before listen, so the first request already resolves to a real cluster.
  const stopGeoIp = startGeoIp({ country: env.GEOIP_DB_PATH, asn: env.GEOIP_ASN_DB_PATH }, app.log);
  await app.listen({ port: env.PORT, host: "0.0.0.0" });
  const stopLedgerCheck = startLedgerCheck(ctx, app.log);
  const stopModerationAlerts = startModerationAlerts(ctx, app.log);

  // A deploy or `systemctl stop` sends SIGTERM: stop taking connections, let
  // open requests (a payout approval mid-transaction) finish, then close the
  // pools. The timer is the backstop for a request that never ends.
  let closing = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, "shutting down");
    stopLedgerCheck();
    stopModerationAlerts();
    stopGeoIp();
    setTimeout(() => process.exit(1), SHUTDOWN_GRACE_MS).unref();
    app.close().then(
      () => process.exit(0),
      (err: unknown) => {
        app.log.error({ err }, "shutdown failed");
        process.exit(1);
      },
    );
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

const READY_TIMEOUT_MS = 2_000;
const SHUTDOWN_GRACE_MS = 10_000;

/** Resolves true when the check succeeds in time, false otherwise; never throws. */
async function withTimeout(check: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  try {
    return await Promise.race([check.then(() => true, () => false), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// A bad environment or a taken port must stop the process with a non-zero
// code so the supervisor restarts or alerts, not leave it half started.
main().catch((error: unknown) => {
  console.error(`[MeanTime API] failed to start: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
