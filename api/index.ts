import type { IncomingMessage, ServerResponse } from "node:http";
import { PrismaClient } from "@prisma/client";
import { clock } from "../packages/contracts";
import { createApp } from "../apps/api/src/app";
import { googleVerifier } from "../apps/api/src/modules/account/auth";
import { loadCipher } from "../apps/api/src/core/encryption";

let app: ReturnType<typeof createApp> | undefined;
export default function handler(req: IncomingMessage, res: ServerResponse) {
  const {
    DATABASE_URL,
    SESSION_SECRET,
    WEB_ORIGIN,
    OWNER_EMAIL,
    GOOGLE_CLIENT_ID,
    OWNER_TIMEZONE,
  } = process.env;
  if (
    !DATABASE_URL ||
    !process.env.DATA_KEY ||
    !SESSION_SECRET ||
    !WEB_ORIGIN?.startsWith("https://") ||
    !OWNER_EMAIL ||
    !GOOGLE_CLIENT_ID
  ) {
    res.writeHead(503, {
      "content-type": "application/json",
      "cache-control": "no-store",
    });
    res.end(
      JSON.stringify({
        error: {
          code: "CONFIG",
          message: "Sunucu yapılandırması tamamlanmadı.",
        },
      }),
    );
    return;
  }
  app ??= createApp(new PrismaClient(), {
    secret: SESSION_SECRET,
    cipher: loadCipher(),
    origin: WEB_ORIGIN,
    timeZone: OWNER_TIMEZONE || "Europe/Istanbul",
    ownerEmail: OWNER_EMAIL,
    verify: googleVerifier(GOOGLE_CLIENT_ID),
    clock,
  });
  app(req, res);
}
