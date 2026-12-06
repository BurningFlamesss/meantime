import { spawn, type ChildProcess } from "node:child_process";
import { watch } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Logger, Plugin } from "vite";

/**
 * Serves the docs site (apps/docs) under /docs on the web dev server, so
 * `vite dev` on :3000 is the only URL a developer needs.
 *
 * It runs `astro build` with `base: "/docs"` and serves the static output,
 * rebuilding when a docs file changes; open docs tabs reload themselves. A
 * build takes about two seconds. Proxying `astro dev` instead does not work:
 * Astro serves its Vite internals (`/@vite/client`, `/@fs/…`, `/src/…`) at the
 * root whatever the base, where they collide with the web app's own. A build
 * also gives the Starlight search, which `astro dev` does not have.
 *
 * Dev only: a production build keeps the docs on their own subdomain
 * (docs.meantime.tech, a static build behind Caddy).
 */
export const DOCS_DEV_BASE = "/docs";

const docsRoot = fileURLToPath(new URL("../docs/", import.meta.url));
// Two output folders, used in turn, so a request never reads a half-written build.
const outDirs = ["a", "b"].map((name) =>
  path.join(docsRoot, "node_modules", ".cache", "meantime-docs-dev", name),
);
const RELOAD_PATH = `${DOCS_DEV_BASE}/__reload`;

interface DocsState {
  astroBin: string;
  logger: Logger;
  /** The folder being served; null until the first build succeeds. */
  dir: string | null;
  version: string;
  error: string | null;
  building: ChildProcess | null;
  queued: boolean;
  clients: Set<ServerResponse>;
}

// A config edit restarts Vite and re-runs this module, so the state (builds,
// watchers, reload clients) lives on globalThis and is set up once per process.
const holder = globalThis as typeof globalThis & {
  __meantimeDocsDev?: DocsState;
  /** The earlier proxy design kept an `astro dev` child here. */
  __meantimeDocsChild?: ChildProcess;
};

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};

function rebuild(state: DocsState): void {
  if (state.building) {
    state.queued = true;
    return;
  }
  const target = state.dir === outDirs[0] ? outDirs[1] : outDirs[0];
  if (!target) return;
  const started = Date.now();
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DOCS_BASE: DOCS_DEV_BASE,
    DOCS_APP_URL: "/",
    DOCS_OUT_DIR: target,
  };
  // Vite sets NODE_ENV=development; Astro builds for production.
  delete env.NODE_ENV;
  const child = spawn(process.execPath, [state.astroBin, "build"], {
    cwd: docsRoot,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  state.building = child;
  const output: string[] = [];
  const collect = (chunk: Buffer) => {
    output.push(chunk.toString());
    if (output.length > 400) output.shift();
  };
  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);
  const finish = (ok: boolean, detail: string) => {
    state.building = null;
    if (ok) {
      state.dir = target;
      state.version = Date.now().toString(36);
      state.error = null;
      state.logger.info(`[docs] built ${DOCS_DEV_BASE} in ${((Date.now() - started) / 1000).toFixed(1)}s`, {
        timestamp: true,
      });
      for (const client of state.clients) client.write(`data: ${state.version}\n\n`);
    } else {
      state.error = detail;
      state.logger.warn(`[docs] build failed; ${state.dir ? "serving the last good build" : "/docs is unavailable"}.\n${detail}`);
    }
    if (state.queued) {
      state.queued = false;
      rebuild(state);
    }
  };
  child.on("error", (err) => finish(false, err.message));
  child.on("exit", (code) => {
    const tail = output.join("").trim().split("\n").slice(-20).join("\n");
    finish(code === 0, tail);
  });
}

function watchDocs(state: DocsState): void {
  let timer: NodeJS.Timeout | undefined;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => rebuild(state), 250);
  };
  for (const target of ["src", "public", "astro.config.mjs"]) {
    try {
      watch(path.join(docsRoot, target), { recursive: true }, schedule).on("error", () => undefined);
    } catch {
      state.logger.warn(`[docs] cannot watch apps/docs/${target}; restart the dev server to pick up changes.`);
    }
  }
}

function page(res: ServerResponse, status: number, title: string, body: string, refresh: boolean): void {
  res.statusCode = status;
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  const escaped = body.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  res.end(
    `<!doctype html><meta charset="utf-8">${refresh ? '<meta http-equiv="refresh" content="1">' : ""}` +
      `<title>${title}</title><body style="background:#0b0d0c;color:#e8ece9;font:14px ui-monospace,monospace;padding:40px">` +
      `<p>${title}</p><pre style="white-space:pre-wrap;color:#9aa39e">${escaped}</pre></body>`,
  );
}

async function sendFile(res: ServerResponse, file: string, status: number, state: DocsState): Promise<void> {
  const ext = path.extname(file).toLowerCase();
  let data: Buffer | string = await readFile(file);
  if (ext === ".html") {
    // Reload when a newer build than the one this page came from is announced.
    const script =
      `<script>(()=>{const s=new EventSource(${JSON.stringify(RELOAD_PATH)});` +
      `s.onmessage=(e)=>{if(e.data!==${JSON.stringify(state.version)})location.reload()}})()</script>`;
    data = data.toString().replace(/<\/body>/i, `${script}</body>`);
  }
  res.statusCode = status;
  res.setHeader("content-type", TYPES[ext] ?? "application/octet-stream");
  res.setHeader("cache-control", "no-cache");
  res.end(data);
}

async function isFile(file: string): Promise<"file" | "dir" | null> {
  try {
    const info = await stat(file);
    return info.isFile() ? "file" : info.isDirectory() ? "dir" : null;
  } catch {
    return null;
  }
}

async function handle(req: IncomingMessage, res: ServerResponse, state: DocsState): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  const pathname = url.pathname;

  if (pathname === RELOAD_PATH) {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-store",
      connection: "keep-alive",
    });
    res.write(`data: ${state.version}\n\n`);
    state.clients.add(res);
    req.on("close", () => state.clients.delete(res));
    return;
  }
  if (pathname === DOCS_DEV_BASE) {
    res.writeHead(302, { location: `${DOCS_DEV_BASE}/${url.search}` });
    res.end();
    return;
  }
  const dir = state.dir;
  if (!dir) {
    if (state.error) page(res, 500, "The docs build failed. Fix it and save; this page retries.", state.error, true);
    else page(res, 503, "Building the docs…", "", true);
    return;
  }

  let relative: string;
  try {
    relative = decodeURIComponent(pathname.slice(DOCS_DEV_BASE.length));
  } catch {
    page(res, 400, "Bad request", "", false);
    return;
  }
  const file = path.join(dir, path.normalize(relative));
  if (file !== dir && !file.startsWith(dir + path.sep)) {
    page(res, 404, "Not found", "", false);
    return;
  }

  const kind = pathname.endsWith("/") ? "dir" : await isFile(file);
  if (kind === "file") return sendFile(res, file, 200, state);
  if (kind === "dir") {
    if (!pathname.endsWith("/")) {
      res.writeHead(302, { location: `${pathname}/${url.search}` });
      res.end();
      return;
    }
    const index = path.join(file, "index.html");
    if ((await isFile(index)) === "file") return sendFile(res, index, 200, state);
  }
  const notFound = path.join(dir, "404.html");
  if ((await isFile(notFound)) === "file") return sendFile(res, notFound, 404, state);
  page(res, 404, "Not found", "", false);
}

export function docsDevServer(): Plugin {
  return {
    name: "meantime-docs-dev",
    apply: "serve",
    configureServer(server) {
      const logger = server.config.logger;
      const legacy = holder.__meantimeDocsChild;
      if (legacy && legacy.exitCode === null) legacy.kill();
      holder.__meantimeDocsChild = undefined;

      let state = holder.__meantimeDocsDev;
      if (state) {
        state.logger = logger;
      } else {
        let astroBin: string;
        try {
          const astroPkg = createRequire(path.join(docsRoot, "package.json")).resolve("astro/package.json");
          astroBin = path.join(path.dirname(astroPkg), "bin", "astro.mjs");
        } catch {
          logger.warn("[docs] apps/docs dependencies are missing; run pnpm install. /docs is unavailable.");
          return;
        }
        state = {
          astroBin,
          logger,
          dir: null,
          version: "",
          error: null,
          building: null,
          queued: false,
          clients: new Set(),
        };
        holder.__meantimeDocsDev = state;
        const current = state;
        process.once("exit", () => current.building?.kill());
        logger.info(`[docs] building the docs for ${DOCS_DEV_BASE}`, { timestamp: true });
        rebuild(state);
        watchDocs(state);
      }

      const active = state;
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? "/").split("?")[0] ?? "/";
        if (pathname !== DOCS_DEV_BASE && !pathname.startsWith(`${DOCS_DEV_BASE}/`)) return next();
        handle(req, res, active).catch(next);
      });
    },
  };
}
