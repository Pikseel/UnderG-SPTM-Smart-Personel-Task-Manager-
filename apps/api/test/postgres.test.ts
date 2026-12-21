import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { createApp } from "../src/app";
import { transaction } from "../src/core/storage";

test(
  "PostgreSQL ile oturum, sürüm kontrolü ve geri alma",
  {
    skip: process.env.SPTM_TEST_DB !== "1",
  },
  async () => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(["db", "127.0.0.1", "localhost"].includes(url.hostname));
    const schema = "sptm_test_" + randomUUID().replaceAll("-", "");
    url.searchParams.set("schema", schema);
    const address = url.toString();
    execFileSync(
      process.execPath,
      [process.env.npm_execpath!, "run", "db:migrate"],
      {
        env: { ...process.env, DATABASE_URL: address, DIRECT_URL: address },
      },
    );
    const db = new PrismaClient({ datasourceUrl: address });
    const origin = "http://localhost:5173";
    let now = Date.parse("2026-12-21T13:00:00Z");
    const api = request(
      createApp(db, {
        origin,
        timeZone: "Europe/Istanbul",
        secret: randomUUID(),
        clock: { now: () => new Date(now) },
        ownerEmail: "owner@example.invalid",
        verify: async (subject) => ({
          subject,
          name: "İş Çizelgesi",
          email: subject + "@example.invalid",
        }),
      }),
    );
    const login = (googleIdToken: string) =>
      api.post("/api/auth/google").send({ client: "android", googleIdToken });
    try {
      await login("someone").expect(403);
      const { body } = await login("owner").expect(200);
      const bearer = "Bearer " + body.token;
      const id = body.session.id;
      await login("someone").expect(403);
      const web = await api
        .post("/api/auth/google")
        .set("Origin", origin)
        .send({ client: "web", googleIdToken: "owner" })
        .expect(200);
      assert.equal(web.body.token, undefined);
      const cookie = web.headers["set-cookie"][0];
      assert.match(cookie, /HttpOnly/);
      assert.match(cookie, /Secure/);
      assert.match(cookie, /SameSite=Strict/);
      const cookieValue = cookie.split(";")[0];
      await api.get("/api/tasks").set("Cookie", cookieValue).expect(501);
      const read = () =>
        api.get("/api/settings").set("Cookie", cookieValue).expect(200);
      const settings = (await read()).body;
      const put = (data: object) =>
        api.put("/api/settings").set("Authorization", bearer).send(data);
      await put({ ...settings, ownerId: randomUUID() }).expect(400);
      const changed = {
        ...settings,
        timeZone: "Europe/Berlin",
        taskLeadMinutes: 25,
      };
      const writes = await Promise.all([put(changed), put(changed)]);
      assert.deepEqual(writes.map((r) => r.status).sort(), [200, 409]);
      assert.equal((await read()).body.timeZone, "Europe/Berlin");
      assert.equal((await read()).body.taskLeadMinutes, 25);
      await assert.rejects(
        transaction(db, id, async ({ tx, ownerId }) => {
          await tx.context.create({ data: { ownerId, name: "deneme" } });
          throw new Error("rollback");
        }),
        /rollback/,
      );
      assert.equal(await db.context.count(), 0);
      now += 86400000;
      await api.get("/api/session").set("Authorization", bearer).expect(401);
    } finally {
      // The identifier is generated above from a random UUID, never from a URL or request.
      await db.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE');
      await db.$disconnect();
    }
  },
);
