import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { Reader, type AsnResponse, type CountryResponse } from "mmdb-lib";
import {
  LOCAL_GEO_CLUSTER,
  UNKNOWN_GEO_CLUSTER,
  clusterForCountry,
} from "@meantime/shared";

/**
 * Privacy-preserving geo resolution. The raw client IP is used only in
 * memory, looked up in an offline database on this host, mapped to a coarse
 * cluster (e.g. "NA-EAST"), and discarded. No IP leaves the process: there is
 * no lookup service to call, so no third party learns who visits. The
 * country code is dropped too; impressions and analytics carry the cluster.
 *
 * The databases are DB-IP's free "IP to Country Lite" and "IP to ASN Lite"
 * (CC BY 4.0, monthly), fetched by `pnpm geoip:update`. Without them every
 * public IP resolves to XX-UNKNOWN, so geo-targeted campaigns match nobody;
 * `productionIssues` warns about that.
 */

export interface GeoResolution {
  cluster: string; // e.g. "NA-EAST", "EU-WEST", "APAC-SE"
  asn: number | null;
  ipHash: string; // SHA-256 with a per-deploy salt, for equality checks only
}

interface GeoDatabases {
  country: Reader<CountryResponse> | null;
  asn: Reader<AsnResponse> | null;
}

const databases: GeoDatabases = { country: null, asn: null };

/** Loopback, private, link-local and CGNAT space: never in a GeoIP database. */
export function isLocalAddress(ip: string): boolean {
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) {
    const [a = 0, b = 0] = v4.split(".").map(Number);
    return (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  const lower = ip.toLowerCase();
  return lower === "::1" || lower.startsWith("fe80:") || /^f[cd][0-9a-f]{2}:/.test(lower);
}

function lookup<T extends CountryResponse | AsnResponse>(reader: Reader<T> | null, ip: string): T | null {
  if (!reader) return null;
  try {
    return reader.get(ip);
  } catch {
    // A malformed address (a misconfigured proxy header) is just unknown.
    return null;
  }
}

/**
 * The salt comes from the validated environment, threaded through by callers.
 * It must not be read at module scope: ES-module top-level code runs before
 * `loadEnv()` populates process.env, which would silently bake in a
 * placeholder for every deployment.
 */
export function resolveGeo(ip: string | undefined, salt: string): GeoResolution {
  const ipHash = createHash("sha256").update(`${salt}:${ip ?? ""}`).digest("hex");
  if (!ip) return { cluster: UNKNOWN_GEO_CLUSTER, asn: null, ipHash };
  if (isLocalAddress(ip)) return { cluster: LOCAL_GEO_CLUSTER, asn: null, ipHash };

  const place = lookup(databases.country, ip);
  const country = place?.country?.iso_code ?? place?.registered_country?.iso_code ?? null;
  const cluster = clusterForCountry(country, place?.continent?.code ?? null);
  const asn = lookup(databases.asn, ip)?.autonomous_system_number ?? null;
  return { cluster, asn, ipHash };
}

/**
 * Map an IP to a geo cluster for campaign-target matching. Returns the same
 * coarse label used everywhere else so the raw IP never crosses this module.
 */
export function clusterForIp(ip: string | undefined, salt: string): string {
  return resolveGeo(ip, salt).cluster;
}

/* ------------------------------- loading ------------------------------- */

interface GeoLog {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

/** A monthly file; checking twice a day picks up an update within hours. */
const RELOAD_INTERVAL_MS = 12 * 60 * 60_000;

function loadReader<T extends CountryResponse | AsnResponse>(
  path: string,
  log: GeoLog,
  label: string,
): Reader<T> | null {
  try {
    const reader = new Reader<T>(readFileSync(path));
    log.info({ database: label, built: new Date(reader.metadata.buildEpoch).toISOString() }, "geoip database loaded");
    return reader;
  } catch (error) {
    log.warn({ database: label, err: error instanceof Error ? error.message : String(error) }, "geoip database unavailable");
    return null;
  }
}

function mtimeOf(path: string): number | null {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return null;
  }
}

/**
 * Load the databases now and reload one when its file changes (a monthly
 * `pnpm geoip:update` needs no restart). A failed reload keeps the reader
 * already in memory. Returns a stop function for shutdown.
 */
export function startGeoIp(
  paths: { country?: string; asn?: string },
  log: GeoLog,
): () => void {
  const seen = new Map<string, number | null>();
  const refresh = (initial: boolean) => {
    if (paths.country) {
      const mtime = mtimeOf(paths.country);
      if (initial || (mtime !== null && mtime !== seen.get(paths.country))) {
        const reader = loadReader<CountryResponse>(paths.country, log, "country");
        if (reader || initial) databases.country = reader ?? databases.country;
        seen.set(paths.country, mtime);
      }
    }
    if (paths.asn) {
      const mtime = mtimeOf(paths.asn);
      if (initial || (mtime !== null && mtime !== seen.get(paths.asn))) {
        const reader = loadReader<AsnResponse>(paths.asn, log, "asn");
        if (reader || initial) databases.asn = reader ?? databases.asn;
        seen.set(paths.asn, mtime);
      }
    }
  };
  refresh(true);
  if (!paths.country && !paths.asn) return () => undefined;
  const timer = setInterval(() => refresh(false), RELOAD_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}

/** Whether a country database is in memory, for `/admin/overview`. */
export function geoIpLoaded(): boolean {
  return databases.country !== null;
}
