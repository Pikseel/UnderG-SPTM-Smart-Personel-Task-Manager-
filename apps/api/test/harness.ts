import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { createApp } from "../src/app";
import { FieldCipher } from "../src/core/encryption";

// Runs `work` against a temporary PostgreSQL schema with one signed-in owner.
export const withDatabase = { skip: process.env.SPTM_TEST_DB !== "1" };
type AppConfig = Parameters<typeof createApp>[1];
type Modules = NonNullable<Parameters<typeof createApp>[2]>;
export type Base = {
  db: PrismaClient;
  cipher: FieldCipher;
  clock: { now: () => Date; set: (at: string) => void };
};
export async function harness<T extends { modules: Modules }>(
  start: string,
  setup: (base: Base) => T & { config?: Partial<AppConfig> },
  work: (
    context: Base &
      T & {
        owner: { id: string; timeZone: string };
        // Sessions last a day: sign in again after moving the clock further.
        signIn: () => Promise<void>;
        call: (
          method: "get" | "post" | "put" | "delete",
          path: string,
          data?: object,
        ) => request.Test;
      },
  ) => Promise<void>,
) {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["db", "127.0.0.1", "localhost"].includes(url.hostname));
  const schema = "sptm_test_" + randomUUID().replaceAll("-", "");
  url.searchParams.set("schema", schema);
  const address = url.toString();
  execFileSync(
    process.execPath,
    [process.env.npm_execpath!, "run", "db:migrate"],
    { env: { ...process.env, DATABASE_URL: address, DIRECT_URL: address } },
  );
  const db = new PrismaClient({ datasourceUrl: address });
  let now = Date.parse(start);
  const clock = {
    now: () => new Date(now),
    set: (at: string) => {
      now = Date.parse(at);
    },
  };
  const cipher = new FieldCipher("ab".repeat(32));
  try {
    const base = { db, cipher, clock };
    const parts = setup(base);
    const api = request(
      createApp(
        db,
        {
          origin: "http://localhost:5173",
          timeZone: "Europe/Istanbul",
          secret: randomUUID(),
          cipher,
          clock,
          verify: async (subject) => ({
            subject,
            name: "Sahip",
            email: subject + "@example.invalid",
          }),
          ...parts.config,
        },
        parts.modules,
      ),
    );
    let token = "";
    let id = "";
    const signIn = async () => {
      const { body } = await api
        .post("/api/auth/google")
        .send({ client: "android", googleIdToken: "owner" })
        .expect(200);
      token = body.token;
      id = body.session.id;
    };
    await signIn();
    await work({
      ...base,
      ...parts,
      signIn,
      owner: { id, timeZone: "Europe/Istanbul" },
      call: (method, path, data) => {
        const r = api[method]("/api/" + path).set(
          "Authorization",
          "Bearer " + token,
        );
        return data ? r.send(data) : r;
      },
    });
  } finally {
    await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await db.$disconnect();
  }
}
