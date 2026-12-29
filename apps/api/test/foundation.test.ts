import test from "node:test";
import { FieldCipher } from "../src/core/encryption";
import assert from "node:assert/strict";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { createApp } from "../src/app";
import { checkWrite, nextVersion } from "../src/core/storage";
import { SchedulerService } from "../src/modules/scheduler";
import { localDate, clock } from "../../../packages/contracts";

test("UTC gününden farklı Owner günü ve sürüm artışı", () => {
  const now = new Date("2026-12-20T22:00:00Z");
  assert.equal(localDate(now, "Europe/Istanbul"), "2026-12-21");
  assert.equal(localDate(now, "America/New_York"), "2026-12-20");
  assert.equal(nextVersion(now, now).getTime(), now.getTime() + 1);
});
test("kayıt yok ve sürüm çakışması farklı hatalardır", async () => {
  await assert.rejects(
    checkWrite({ count: 0 }, async () => null),
    { status: 404 },
  );
  await assert.rejects(
    checkWrite({ count: 0 }, async () => true),
    { status: 409 },
  );
});
test("geçersiz istekler veritabanına ulaşmaz", async () => {
  const db = new PrismaClient();
  const app = createApp(db, {
    secret: "a".repeat(48),
    cipher: new FieldCipher("ab".repeat(32)),
    clock,
    timeZone: "UTC",
    origin: "https://localhost",
    verify: async () => {
      throw Error();
    },
  });
  await request(app).get("/api/session").expect(401);
  await request(app)
    .get("/api/settings")
    .set("Authorization", "Bearer invalid")
    .expect(401);
  await request(app)
    .post("/api/auth/google")
    .send({ client: "android", googleIdToken: "bad" })
    .expect(401);
  await request(app)
    .post("/api/auth/google")
    .send({ client: "web", googleIdToken: "bad", ownerId: "fake" })
    .expect(400);
  await request(app)
    .post("/api/auth/google")
    .set("Origin", "https://wrong.example")
    .send({ client: "web", googleIdToken: "bad" })
    .expect(403);
  await db.$disconnect();
});
test("başlangıç telafisi, tek tick, eşzamanlı manuel poll ve bağımsız bildirim", async () => {
  const owner = { id: "1", timeZone: "UTC" };
  const calls: string[] = [];
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const scheduler = new SchedulerService(clock, async () => owner, {
    rollover: async () => {
      calls.push("day");
    },
    pollChanges: async () => {
      calls.push("poll");
      await pending;
    },
    dispatchDue: async () => {
      calls.push("dispatch");
    },
  });
  try {
    const first = scheduler.start();
    assert.equal(first, scheduler.tick());
    await first;
    const manual = scheduler.poll(owner);
    assert.equal(manual, scheduler.poll(owner));
    await scheduler.tick();
    assert.equal(calls.filter((c) => c === "day").length, 2);
    assert.equal(calls.filter((c) => c === "dispatch").length, 2);
    assert.equal(calls.filter((c) => c === "poll").length, 1);
  } finally {
    finish();
    await scheduler.stop();
  }
});
test("anlık eşitleme başarısız olsa da beş dakikalık tarama devam eder", async () => {
  const owner = { id: "1", timeZone: "UTC" };
  const attempts: number[] = [];
  const errors: string[] = [];
  let minute = 0;
  const scheduler = new SchedulerService(
    clock,
    async () => owner,
    {
      pollChanges: async () => {
        attempts.push(minute);
        if (minute === 1) throw new Error("offline");
      },
    },
    (job) => errors.push(job),
  );
  const tick = async () => {
    await scheduler.tick(new Date(minute * 60_000));
    await new Promise<void>((resolve) => setImmediate(resolve));
  };
  await tick();
  minute = 1;
  scheduler.afterCalendarWrite(owner);
  await tick();
  assert.deepEqual(errors, ["poll"]);
  minute = 4;
  await tick();
  assert.deepEqual(attempts, [0, 1]);
  minute = 5;
  await tick();
  await scheduler.stop();
  assert.deepEqual(attempts, [0, 1, 5]);
});
test("eşitleme sırasında yapılan değişiklikler tek bir ek tur başlatır", async () => {
  const owner = { id: "1", timeZone: "UTC" };
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const events: string[] = [];
  const scheduler = new SchedulerService(clock, async () => owner, {
    pollChanges: async () => {
      events.push("start");
      await pending;
      events.push("done");
    },
  });
  const active = scheduler.poll(owner);
  await Promise.resolve();
  scheduler.afterCalendarWrite(owner);
  scheduler.afterCalendarWrite(owner);
  assert.equal(scheduler.poll(owner), active);
  finish();
  await scheduler.stop();
  assert.deepEqual(events, ["start", "done", "start", "done"]);
});
test("kapanış, mevcut tick içinde sonradan başlayan takvim sorgusunu bekler", async () => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const events: string[] = [];
  const scheduler = new SchedulerService(
    clock,
    async () => ({ id: "1", timeZone: "UTC" }),
    {
      pollChanges: async () => {
        events.push("poll");
        await pending;
        events.push("done");
      },
    },
  );
  const started = scheduler.start();
  const stopped = scheduler.stop().then(() => events.push("stop"));
  try {
    await started;
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual(events, ["poll"]);
  } finally {
    finish();
    await stopped;
  }
  assert.deepEqual(events, ["poll", "done", "stop"]);
});
