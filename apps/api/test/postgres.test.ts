import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { createApp } from "../src/app";
import { transaction } from "../src/core/storage";
import { FieldCipher } from "../src/core/encryption";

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
    const cipher = new FieldCipher("cd".repeat(32));
    const secret = randomUUID();
    const revoked: string[] = [];
    const updates: string[] = [];
    const api = request(
      createApp(db, {
        origin,
        timeZone: "Europe/Istanbul",
        secret,
        cipher,
        reschedule: async (scope, settings) => {
          assert.equal(
            (
              await scope.tx.user.findUniqueOrThrow({
                where: { id: scope.ownerId },
              })
            ).timeZone,
            settings.timeZone,
          );
          updates.push(settings.timeZone);
        },
        revoke: async (_provider, token) => {
          revoked.push(token);
          throw new Error("offline");
        },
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
      for (const flag of [
        "habitReminders",
        "weeklySuggestions",
        "prioritySuggestions",
      ]) {
        assert.equal(settings[flag], false);
        await put({ ...settings, [flag]: true }).expect(400);
      }
      await put({
        ...settings,
        supportedFeatures: ["habitReminders"],
        habitReminders: true,
      }).expect(400);
      const changed = {
        ...settings,
        timeZone: "Europe/Berlin",
        taskLeadMinutes: 25,
      };
      const writes = await Promise.all([put(changed), put(changed)]);
      assert.deepEqual(writes.map((r) => r.status).sort(), [200, 409]);
      assert.deepEqual(updates, ["Europe/Berlin"]);
      assert.equal((await read()).body.timeZone, "Europe/Berlin");
      assert.equal((await read()).body.taskLeadMinutes, 25);
      // A web edit must be visible to Android on refresh, and invalidate stale forms.
      const webSettings = {
        ...(await read()).body,
        morningPlanningTime: "07:35",
        weeklyReviewDay: 3,
        appointmentLeadMinutes: 45,
      };
      const saveOnWeb = (originHeader: string) =>
        api
          .put("/api/settings")
          .set("Origin", originHeader)
          .set("Cookie", cookieValue)
          .send(webSettings);
      await saveOnWeb("https://other.example").expect(403);
      const saved = await saveOnWeb(origin).expect(200);
      assert.notEqual(saved.body.updatedAt, webSettings.updatedAt);
      await put(webSettings).expect(409);
      const refreshed = await api
        .get("/api/settings")
        .set("Authorization", bearer)
        .expect(200);
      assert.deepEqual(refreshed.body, saved.body);
      assert.equal(refreshed.body.morningPlanningTime, "07:35");
      assert.equal(refreshed.body.weeklyReviewDay, 3);
      assert.equal(refreshed.body.appointmentLeadMinutes, 45);
      assert.equal(updates.length, 2);
      // Simulate a newly registered module using the same authenticated owner and database.
      let rejectUpdate = true;
      const scoped = request(
        createApp(db, {
          origin,
          secret,
          clock: { now: () => new Date(now) },
          timeZone: "UTC",
          cipher,
          verify: async () => {
            throw Error("unexpected login");
          },
          supportedFeatures: ["habitReminders"],
          reschedule: async () => {
            if (rejectUpdate) throw Error("test callback failure");
          },
        }),
      );
      const writeFeature = () =>
        scoped
          .put("/api/settings")
          .set("Authorization", bearer)
          .send({ ...refreshed.body, habitReminders: true });
      await writeFeature().expect(500);
      assert.deepEqual((await read()).body, refreshed.body);
      const caps = await scoped
        .get("/api/settings")
        .set("Authorization", bearer)
        .expect(200);
      assert.deepEqual(caps.body.supportedFeatures, ["habitReminders"]);
      rejectUpdate = false;
      await writeFeature().expect(200);
      const persisted = await scoped
        .get("/api/settings")
        .set("Cookie", cookieValue)
        .expect(200);
      assert.equal(persisted.body.habitReminders, true);
      assert.equal((await read()).body.habitReminders, false);
      await assert.rejects(
        transaction(db, id, async ({ tx, ownerId }) => {
          await tx.context.create({ data: { ownerId, name: "deneme" } });
          throw new Error("rollback");
        }),
        /rollback/,
      );
      assert.equal(await db.context.count(), 0);
      const note = "Bugün öğren ve paylaş 🎯";
      const sealed = cipher.seal(id, "Vision.statementEnc", note);
      assert.notDeepEqual(cipher.seal(id, "Vision.statementEnc", note), sealed);
      assert.throws(() =>
        cipher.open(randomUUID(), "Vision.statementEnc", sealed),
      );
      assert.throws(() => cipher.open(id, "Mission.statementEnc", sealed));
      const tampered = sealed.slice();
      tampered[13] ^= 1;
      assert.throws(() => cipher.open(id, "Vision.statementEnc", tampered));
      await db.vision.create({ data: { ownerId: id, statementEnc: sealed } });
      await db.calendarAccount.create({
        data: {
          ownerId: id,
          provider: "GOOGLE",
          accountName: "Örnek",
          syncToken: "sync-secret",
          refreshTokenEnc: cipher.seal(
            id,
            "CalendarAccount.refreshTokenEnc",
            "oauth-secret",
          ),
        },
      });
      await db.deviceRegistration.create({
        data: {
          ownerId: id,
          channel: "FCM",
          token: "device-secret",
          lastSeenAt: new Date(now),
        },
      });
      const archive = await api
        .get("/api/account/export")
        .set("Cookie", cookieValue)
        .expect(200);
      assert.match(archive.headers["content-disposition"], /attachment/);
      assert.equal(archive.body.formatVersion, 1);
      assert.equal(Object.keys(archive.body.records).length, 30);
      assert.equal(archive.body.records.Vision[0].statement, note);
      assert.doesNotMatch(
        archive.text,
        /ownerId|googleSubject|refreshToken|sync-secret|oauth-secret|device-secret|statementEnc/,
      );
      const remove = (updatedAt: string, confirmed: boolean) =>
        api
          .delete("/api/account")
          .set("Authorization", bearer)
          .send({ updatedAt, confirmed });
      const current = (await read()).body.updatedAt;
      await remove(current, false).expect(400);
      await remove(settings.updatedAt, true).expect(409);
      assert.deepEqual(revoked, []);
      await remove(current, true).expect(204);
      assert.deepEqual(revoked, ["oauth-secret"]);
      assert.equal(await db.user.count(), 0);
      assert.equal(await db.deviceRegistration.count(), 0);
      assert.equal(await db.vision.count(), 0);
      await api.get("/api/session").set("Cookie", cookieValue).expect(401);
      await api.get("/api/settings").set("Authorization", bearer).expect(401);
      const newLogin = await login("owner").expect(200);
      now += 86400000;
      await api
        .get("/api/session")
        .set("Authorization", "Bearer " + newLogin.body.token)
        .expect(401);
    } finally {
      // The identifier is generated above from a random UUID, never from a URL or request.
      await db.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE');
      await db.$disconnect();
    }
  },
);
