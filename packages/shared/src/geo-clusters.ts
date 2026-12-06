/**
 * Country → serving cluster. The API resolves a request's IP to an ISO
 * 3166-1 alpha-2 country with an offline database, maps it here, and keeps
 * only the cluster: country codes are never stored either. This mirrors the
 * studio's map (`apps/web/.../studio/geoNames.ts`), which advertisers pick
 * from by name; keep the two in step.
 */
export const GEO_CLUSTER_IDS = [
  "NA-EAST",
  "NA-WEST",
  "EU-WEST",
  "EU-CENTRAL",
  "EU-EAST",
  "APAC-EAST",
  "APAC-SE",
  "LATAM",
  "AF-NORTH",
] as const;

export type GeoClusterId = (typeof GEO_CLUSTER_IDS)[number];

export const UNKNOWN_GEO_CLUSTER = "XX-UNKNOWN";
export const LOCAL_GEO_CLUSTER = "XX-LOCAL";

const COUNTRIES: Record<GeoClusterId, string> = {
  "NA-EAST": "US CA GL PM BM",
  "NA-WEST":
    "MX CU DO HT GT BZ HN SV NI CR PA JM BS PR TT BB AG DM GD KN LC VC AW CW SX BQ KY TC VG VI AI MS MF BL GP MQ",
  LATAM: "BR AR CL PE BO CO EC VE UY PY GY SR GF FK",
  "EU-WEST": "GB IE FR DK NO SE FI IS FO IM JE GG AX SJ MC AD",
  "EU-CENTRAL":
    "DE AT CH NL BE LU HU CZ SK SI HR BA ME RS XK AL MK GR IT PT ES LI SM VA MT CY GI",
  "EU-EAST": "PL EE LV LT BY UA MD RO BG RU TR GE AM AZ KZ IL",
  "APAC-EAST":
    "JP KR KP CN TW HK MO MN AU NZ PG FJ SB VU NC PF WS TO KI TV NR FM MH PW GU MP AS CK NU NF",
  "APAC-SE":
    "AE QA KW OM SA YE IQ SY JO PS LB IR BH AF PK IN LK BD NP BT MV MM TH LA KH VN MY SG ID PH BN TL TJ KG UZ TM IO CX CC",
  "AF-NORTH":
    "EG LY TN DZ MA EH MR SD SS TD NE ML BF NG SN GM GW GN CI GH TG BJ CM GQ SO DJ ER ET KE UG RW BI CD CG CF GA AO NA BW ZW ZM MW MZ ZA MG LS SZ SL LR CV ST KM MU SC RE YT SH",
};

const CLUSTER_BY_COUNTRY = new Map<string, GeoClusterId>(
  GEO_CLUSTER_IDS.flatMap((cluster) =>
    COUNTRIES[cluster].split(" ").map((code): [string, GeoClusterId] => [code, cluster]),
  ),
);

/** For a country the table does not list (a new code, a territory). */
const CLUSTER_BY_CONTINENT: Record<string, GeoClusterId> = {
  NA: "NA-WEST",
  SA: "LATAM",
  EU: "EU-CENTRAL",
  AS: "APAC-SE",
  OC: "APAC-EAST",
  AF: "AF-NORTH",
};

/**
 * The cluster for an ISO country code, falling back to its continent code
 * (`NA`, `SA`, `EU`, `AS`, `OC`, `AF`), then to `XX-UNKNOWN`.
 */
export function clusterForCountry(
  country: string | null | undefined,
  continent?: string | null,
): string {
  const byCountry = country ? CLUSTER_BY_COUNTRY.get(country.toUpperCase()) : undefined;
  if (byCountry) return byCountry;
  const byContinent = continent ? CLUSTER_BY_CONTINENT[continent.toUpperCase()] : undefined;
  return byContinent ?? UNKNOWN_GEO_CLUSTER;
}
