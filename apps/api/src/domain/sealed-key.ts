import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/** Where a key may be sent. A sealed key opens for the place it was sealed for and no other. */
export interface KeyPlace {
  workspaceId: string;
  connectionId: string;
  address: string;
}

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const TAG = { authTagLength: 16 };

const encryptionKey = (secret: string) =>
  Buffer.from(hkdfSync("sha256", secret, "", "runhall model connection key", 32));

const bound = ({ workspaceId, connectionId, address }: KeyPlace) =>
  Buffer.from(JSON.stringify([workspaceId, connectionId, address]));

export function sealKey(secret: string, place: KeyPlace, key: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(secret), iv, TAG).setAAD(bound(place));
  const text = Buffer.concat([cipher.update(key, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), text]).toString("base64");
}

/** Null when it was sealed with another secret or for another place, or was changed since. */
export function openKey(secret: string, place: KeyPlace, sealed: string): string | null {
  const bytes = Buffer.from(sealed, "base64");
  const textStart = IV_LENGTH + TAG.authTagLength;
  try {
    const decipher = createDecipheriv(
      ALGORITHM,
      encryptionKey(secret),
      bytes.subarray(0, IV_LENGTH),
      TAG,
    )
      .setAAD(bound(place))
      .setAuthTag(bytes.subarray(IV_LENGTH, textStart));
    return Buffer.concat([decipher.update(bytes.subarray(textStart)), decipher.final()]).toString();
  } catch {
    return null;
  }
}
