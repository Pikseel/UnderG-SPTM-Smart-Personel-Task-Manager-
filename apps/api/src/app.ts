import express, { type ErrorRequestHandler, type Router } from "express";
import cookieParser from "cookie-parser";
import { Prisma, type PrismaClient } from "@prisma/client";
import { ZodError } from "zod";
import { Failure, transaction, type Scope } from "./core/storage";
import { auth, type Config } from "./modules/account/auth";
import type { FieldCipher } from "./core/encryption";
import {
  deleteAccount,
  deleteConfirmation,
  exportData,
  type Revoke,
} from "./modules/account/data";
import {
  readSettings,
  settingsInput,
  settingsView,
  saveSettings,
} from "./modules/account/settings";
import {
  routes,
  type Session,
  type Settings,
  type SettingFeature,
} from "../../../packages/contracts";

type Run = <T>(work: (scope: Scope) => Promise<T>) => Promise<T>;
export type Register = (routes: Router) => void;
declare global {
  namespace Express {
    interface Locals {
      session: Session;
      run: Run;
    }
  }
}
export function createApp(
  db: PrismaClient,
  config: Config & {
    cipher: FieldCipher;
    revoke?: Revoke;
    supportedFeatures?: readonly SettingFeature[];
    reschedule?: (scope: Scope, settings: Settings) => Promise<void>;
  },
  modules: Register[] = [],
) {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({ limit: "128kb" }), cookieParser());
  const { signIn, signOut, guard } = auth(db, config);
  app.post("/api/auth/google", signIn);
  const api = express.Router();
  api.use(guard, (_req, res, next) => {
    res.locals.run = (work) => transaction(db, res.locals.session.id, work);
    next();
  });
  api.get("/session", (_req, res) => {
    res.json(res.locals.session);
  });
  api.post("/auth/logout", signOut);
  api.get("/account/export", async (_req, res) => {
    const archive = await exportData(
      db,
      res.locals.session.id,
      config.cipher,
      config.clock.now(),
    );
    res
      .attachment("sptm-" + archive.exportedAt.slice(0, 10) + ".json")
      .json(archive);
  });
  api.delete("/account", async (req, res, next) => {
    const confirmation = deleteConfirmation.parse(req.body);
    await deleteAccount(
      db,
      res.locals.session.id,
      confirmation.updatedAt,
      config.cipher,
      config.revoke,
    );
    signOut(req, res, next);
  });
  const supported = config.supportedFeatures ?? [];
  api.get("/settings", async (_req, res) => {
    res.json(settingsView(await res.locals.run(readSettings), supported));
  });
  api.put("/settings", async (req, res) => {
    const data = settingsInput.parse(req.body);
    res.json(
      await res.locals.run(async (scope) => {
        const settings = await saveSettings(
          scope,
          data,
          config.clock.now(),
          supported,
        );
        await config.reschedule?.(scope, settings);
        return settingsView(settings, supported);
      }),
    );
  });
  for (const register of modules) register(api);
  for (const { method, path } of Object.values(routes)) {
    api.all(path, (req, _res, next) => {
      if (req.method === method)
        throw new Failure(
          501,
          "NOT_IMPLEMENTED",
          "Bu işlem henüz kullanıma açılmadı.",
        );
      next();
    });
  }
  app.use("/api", api);
  app.use(() => {
    throw new Failure(404, "NOT_FOUND", "Adres bulunamadı.");
  });
  const error: ErrorRequestHandler = (err, _req, res, _next) => {
    let failure = new Failure(500, "INTERNAL", "İşlem tamamlanamadı.");
    if (err instanceof Failure) failure = err;
    else if (err instanceof ZodError || err?.type === "entity.parse.failed")
      failure = new Failure(400, "INVALID", "İstek alanlarını kontrol edin.");
    else if (err?.type === "entity.too.large")
      failure = new Failure(413, "SIZE", "İstek çok büyük.");
    else if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (["P2002", "P2034"].includes(err.code))
        failure = new Failure(
          409,
          "CONFLICT",
          "Çakışan işlem veya yinelenen kayıt.",
        );
      if (err.code === "P2025")
        failure = new Failure(404, "NOT_FOUND", "Kayıt bulunamadı.");
    }
    if (failure.status === 500) console.error("API request failed", err?.name);
    res
      .status(failure.status)
      .json({ error: { code: failure.code, message: failure.message } });
  };
  app.use(error);
  return app;
}
