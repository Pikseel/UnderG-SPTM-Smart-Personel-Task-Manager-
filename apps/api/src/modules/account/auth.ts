import { OAuth2Client } from "google-auth-library";
import jwt from "jsonwebtoken";
import { z } from "zod";
import type { RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import type { ClockGateway, Session } from "../../../../../packages/contracts";
import { Failure } from "../../core/storage";

type Identity = { subject: string; email: string; name: string };
export type Config = {
  secret: string;
  timeZone: string;
  origin: string;
  ownerEmail?: string;
  clock: ClockGateway;
  verify: (token: string) => Promise<Identity>;
};
export function googleVerifier(clientId?: string): Config["verify"] {
  const google = new OAuth2Client();
  return async (idToken) => {
    if (!clientId)
      throw new Failure(
        503,
        "CONFIG",
        "Google istemci kimliği yapılandırılmadı.",
      );
    const ticket = await google.verifyIdToken({ idToken, audience: clientId });
    const p = ticket.getPayload();
    if (!p?.sub || !p.email || !p.email_verified)
      throw new Error("Unverified identity");
    return { subject: p.sub, email: p.email, name: p.name || p.email };
  };
}
const cookie = "__Host-sptm";
const flags = {
  secure: true,
  httpOnly: true,
  sameSite: "strict",
  path: "/",
} as const;
const issuer = "sptm-api",
  audience = "sptm-clients",
  ttl = 86400;
const denied = () =>
  new Failure(401, "UNAUTHORIZED", "Oturum geçersiz. Yeniden giriş yapın.");
const forbidden = () =>
  new Failure(403, "NOT_OWNER", "Bu Google hesabı için erişim izni yok.");
const login = z.strictObject({
  googleIdToken: z.string().min(1).max(8192),
  client: z.enum(["web", "android"]),
});
const session = (
  u: { id: string; name: string; timeZone: string },
  exp: number,
): Session => ({
  id: u.id,
  name: u.name,
  timeZone: u.timeZone,
  expiresAt: new Date(exp * 1000).toISOString(),
});
export function auth(db: PrismaClient, c: Config) {
  if (Buffer.byteLength(c.secret) < 32)
    throw new Error("SESSION_SECRET en az 32 bayt olmalı.");
  const seconds = () => Math.floor(c.clock.now().getTime() / 1000);
  const signIn: RequestHandler = async (req, res) => {
    const body = login.parse(req.body);
    if (
      (body.client === "web" && req.get("origin") !== c.origin) ||
      (body.client === "android" && req.get("origin"))
    )
      throw forbidden();
    const identity = await c.verify(body.googleIdToken).catch((e) => {
      throw e instanceof Failure ? e : denied();
    });
    const user = await db.$transaction(async (tx) => {
      const owner = await tx.user.findUnique({ where: { singleton: true } });
      if (owner) {
        if (owner.googleSubject !== identity.subject) throw forbidden();
        return owner;
      }
      if (
        c.ownerEmail &&
        c.ownerEmail.toLowerCase() !== identity.email.toLowerCase()
      )
        throw forbidden();
      return tx.user.create({
        data: {
          googleSubject: identity.subject,
          name: identity.name,
          email: identity.email,
          timeZone: c.timeZone,
          settings: { create: {} },
        },
      });
    });
    const iat = seconds(),
      exp = iat + ttl;
    const token = jwt.sign({ iat, exp }, c.secret, {
      algorithm: "HS256",
      issuer,
      audience,
      subject: user.id,
    });
    if (body.client === "web")
      res.cookie(cookie, token, { ...flags, maxAge: ttl * 1000 });
    res.json({
      session: session(user, exp),
      ...(body.client === "android" ? { token } : {}),
    });
  };
  const guard: RequestHandler = async (req, res, next) => {
    const header = req.get("authorization");
    const token = header
      ? header.match(/^Bearer (\S+)$/)?.[1]
      : req.cookies[cookie];
    if (!token) throw denied();
    if (!header && req.method !== "GET" && req.get("origin") !== c.origin)
      throw forbidden();
    let claims;
    try {
      claims = jwt.verify(token, c.secret, {
        algorithms: ["HS256"],
        issuer,
        audience,
        clockTimestamp: seconds(),
      });
    } catch {
      throw denied();
    }
    if (typeof claims === "string" || !claims.exp || !claims.sub)
      throw denied();
    const user = await db.user.findUnique({
      where: { id: claims.sub },
      select: { id: true, name: true, timeZone: true },
    });
    if (!user) throw denied();
    res.locals.session = session(user, claims.exp);
    next();
  };
  const signOut: RequestHandler = (_req, res) => {
    res.clearCookie(cookie, flags).sendStatus(204);
  };
  return { guard, signIn, signOut };
}
