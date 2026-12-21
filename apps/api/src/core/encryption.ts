import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

export type ProtectedField =
  | "Vision.statementEnc"
  | "Mission.statementEnc"
  | "MissionVersion.statementEnc"
  | "TaskNote.textEnc"
  | "DailyNote.textEnc"
  | "AppointmentNote.textEnc"
  | "CalendarAccount.refreshTokenEnc"
  | "SyncRecord.createPayloadEnc"
  | "WeeklyReview.wentWellEnc"
  | "WeeklyReview.wentBadlyEnc"
  | "WeeklyReview.proudOfEnc";

// v1 | 12 byte nonce | 16 byte tag | ciphertext. Bind each field to its owner and purpose.
export class FieldCipher {
  private readonly key: Buffer;
  constructor(hex: string) {
    if (!/^[a-fA-F0-9]{64}$/.test(hex))
      throw new Error("DATA_KEY için 32 baytlık hex anahtar gerekli.");
    this.key = Buffer.from(hex, "hex");
  }
  seal(
    ownerId: string,
    field: ProtectedField,
    plain: string,
  ): Uint8Array<ArrayBuffer> {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, nonce);
    cipher.setAAD(Buffer.from(JSON.stringify([1, ownerId, field])));
    const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return new Uint8Array(
      Buffer.concat([Buffer.from([1]), nonce, cipher.getAuthTag(), data]),
    );
  }
  open(ownerId: string, field: ProtectedField, encoded: Uint8Array) {
    if (encoded[0] !== 1 || encoded.length < 29)
      throw new Error("Geçersiz şifreli veri.");
    const cipher = createDecipheriv(
      "aes-256-gcm",
      this.key,
      encoded.subarray(1, 13),
    );
    cipher.setAAD(Buffer.from(JSON.stringify([1, ownerId, field])));
    cipher.setAuthTag(encoded.subarray(13, 29));
    return Buffer.concat([
      cipher.update(encoded.subarray(29)),
      cipher.final(),
    ]).toString("utf8");
  }
}
export function loadCipher() {
  const key =
    process.env.DATA_KEY ||
    (process.env.DATA_KEY_FILE
      ? readFileSync(process.env.DATA_KEY_FILE, "utf8").trim()
      : "");
  return new FieldCipher(key);
}
