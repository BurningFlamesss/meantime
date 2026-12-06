#!/usr/bin/env node
/**
 * Fetch DB-IP's free "IP to Country Lite" and "IP to ASN Lite" databases
 * (CC BY 4.0: credit "IP Geolocation by DB-IP", https://db-ip.com) into
 * apps/api/data/geoip, or the folder given with --dir. DB-IP publishes a new
 * file each month; run this monthly (a cron or systemd timer). The API reloads
 * a changed file within 12 hours, without a restart.
 *
 * The requests carry no account, key or user data: the files are public.
 * Lookups happen on this host afterwards, so no visitor IP is ever sent out.
 *
 *   pnpm geoip:update
 *   pnpm geoip:update --dir /var/lib/meantime/geoip
 */
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dirFlag = process.argv.indexOf("--dir");
const outDir = resolve(dirFlag > -1 && process.argv[dirFlag + 1] ? process.argv[dirFlag + 1] : join(root, "apps/api/data/geoip"));

const DATABASES = [
  { edition: "dbip-country-lite", file: "dbip-country-lite.mmdb" },
  { edition: "dbip-asn-lite", file: "dbip-asn-lite.mmdb" },
];

/** Every MaxMind DB file ends with this marker before its metadata map. */
const MMDB_METADATA_MARKER = Buffer.from([0xab, 0xcd, 0xef, ...Buffer.from("MaxMind.com")]);

function monthTag(offset) {
  const now = new Date();
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

async function download(edition) {
  // Early in a month the new file may not be out yet: fall back a month.
  for (const offset of [0, 1]) {
    const url = `https://download.db-ip.com/free/${edition}-${monthTag(offset)}.mmdb.gz`;
    const res = await fetch(url, { headers: { "user-agent": "meantime-geoip-update" } });
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    const data = gunzipSync(Buffer.from(await res.arrayBuffer()));
    if (data.lastIndexOf(MMDB_METADATA_MARKER) < 0) throw new Error(`${url} is not an mmdb file`);
    return { data, month: monthTag(offset) };
  }
  throw new Error(`no ${edition} file for ${monthTag(0)} or ${monthTag(1)}`);
}

await mkdir(outDir, { recursive: true });
let failed = false;
for (const { edition, file } of DATABASES) {
  try {
    const { data, month } = await download(edition);
    const target = join(outDir, file);
    const temp = `${target}.tmp-${process.pid}`;
    // Write then rename, so the API never reloads a half-written file.
    await writeFile(temp, data);
    await rename(temp, target).catch(async (error) => {
      await rm(temp, { force: true });
      throw error;
    });
    console.log(`${file}: ${month}, ${(data.length / 1_048_576).toFixed(1)} MiB → ${target}`);
  } catch (error) {
    failed = true;
    console.error(`${edition}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
if (!failed) {
  console.log(`\nSet in the API env:\n  GEOIP_DB_PATH=${join(outDir, "dbip-country-lite.mmdb")}\n  GEOIP_ASN_DB_PATH=${join(outDir, "dbip-asn-lite.mmdb")}`);
}
process.exit(failed ? 1 : 0);
