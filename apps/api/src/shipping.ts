import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { shippingAddressSchema, type ShippingAddress } from "@meantime/shared";

/**
 * Merch shipping addresses are sealed at rest with AES-256-GCM. The database
 * (and its backups) then hold only ciphertext; the key lives in the API's
 * environment. Format: `v1.<iv>.<tag>.<ciphertext>`, each base64url.
 *
 * The claim id is bound as additional authenticated data, so a sealed blob
 * copied onto another claim row fails to open instead of shipping one user's
 * parcel to another user's address.
 */
const VERSION = "v1";

function keyFrom(base64Key: string): Buffer {
  const key = Buffer.from(base64Key, "base64");
  if (key.length !== 32) throw new Error("shipping key must be 32 bytes");
  return key;
}

export function sealShipping(base64Key: string, claimId: string, address: ShippingAddress): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(base64Key), iv);
  cipher.setAAD(Buffer.from(claimId, "utf8"));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(address), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv, tag, ciphertext]
    .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
    .join(".");
}

/** Returns null for a wrong key, a tampered blob or a blob from another claim. */
export function openShipping(
  base64Key: string,
  claimId: string,
  sealed: string,
): ShippingAddress | null {
  const [version, iv, tag, ciphertext] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || !ciphertext) return null;
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      keyFrom(base64Key),
      Buffer.from(iv, "base64url"),
    );
    decipher.setAAD(Buffer.from(claimId, "utf8"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(ciphertext, "base64url")),
      decipher.final(),
    ]).toString("utf8");
    const parsed = shippingAddressSchema.safeParse(JSON.parse(plain));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
