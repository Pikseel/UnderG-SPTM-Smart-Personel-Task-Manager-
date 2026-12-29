import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  appointmentRoutes,
  appointmentService,
} from "../src/modules/appointment";
import {
  calendarListener,
  calendarRoutes,
  calendarSync,
  googleCalendar,
} from "../src/modules/calendar";
import {
  AccessRevoked,
  fromGoogle,
  toGoogle,
  type GoogleEvent,
  type GoogleHttp,
} from "../src/modules/calendar/google";
import { SchedulerService } from "../src/modules/scheduler";
import { harness, withDatabase } from "./harness";

const zone = "Europe/Istanbul";

test("Google etkinliği ile randevu alanları karşılıklı çevrilir", () => {
  const event = (e: object) =>
    fromGoogle(
      { id: "e", etag: '"1"', updated: "2026-12-28T10:00:00Z", ...e },
      zone,
    );
  const allDay = event({
    summary: "Tatil",
    start: { date: "2027-01-01" },
    end: { date: "2027-01-02" },
  });
  assert.equal(allDay.data!.start, "2026-12-31T21:00:00.000Z");
  const back = toGoogle(allDay.data!, zone);
  assert.equal(back.start.date, "2027-01-01");
  assert.equal(back.end.date, "2027-01-02");

  const weekly = {
    title: "Ders",
    start: "2026-12-28T06:00:00.000Z",
    end: "2026-12-28T07:00:00.000Z",
    location: "Z23",
    recurrence: {
      frequency: "WEEKLY" as const,
      daysOfWeek: [1, 3],
      endDate: "2027-01-20",
    },
  };
  const sent = toGoogle(weekly, zone);
  assert.deepEqual(sent.recurrence, [
    "RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270120T205959Z",
  ]);
  const { start, end, ...rest } = sent;
  assert.deepEqual(
    event({
      ...rest,
      start: { dateTime: start.dateTime! },
      end: { dateTime: end.dateTime! },
    }).data,
    weekly,
  );
  // Rules that SPTM cannot store are reported as unknown instead of being lost.
  for (const rule of [
    ["RRULE:FREQ=MONTHLY"],
    ["RRULE:FREQ=DAILY;COUNT=3"],
    ["RRULE:FREQ=WEEKLY;INTERVAL=2"],
    ["RRULE:FREQ=DAILY", "EXDATE:20270101"],
  ])
    assert.equal(
      event({
        start: { dateTime: weekly.start },
        end: { dateTime: weekly.end },
        recurrence: rule,
      }).data!.recurrence,
      undefined,
    );
  const empty = event({
    start: { dateTime: weekly.start },
    end: { dateTime: weekly.start },
  });
  assert.equal(empty.data!.title, "(Başlıksız)");
  assert.ok(empty.data!.end > empty.data!.start);
  assert.equal(event({ status: "cancelled" }).kind, "DELETE");
});

// In-memory Google Calendar with ETags, sync tokens and conditional writes.
function fakeGoogle(now: () => Date) {
  const events = new Map<string, GoogleEvent & { seq: number }>();
  let seq = 0;
  const state = {
    down: false,
    revoked: false,
    expired: false,
    loseNextCreate: false,
    beforeWrite: undefined as undefined | (() => void),
    calls: [] as string[],
  };
  const put = (id: string, patch: Partial<GoogleEvent>, at = now()) => {
    seq++;
    const next = {
      status: "confirmed",
      ...events.get(id),
      ...patch,
      id,
      etag: `"${seq}"`,
      updated: at.toISOString(),
      seq,
    };
    events.set(id, next);
    return next;
  };
  const http: GoogleHttp = async (_token, method, address, options = {}) => {
    if (state.revoked) throw new AccessRevoked();
    if (state.down) throw new Error("network");
    const url = new URL(address);
    const id = decodeURIComponent(url.pathname.split("/events")[1].slice(1));
    state.calls.push(method + (id ? " " + id : ""));
    if (method === "GET" && !id) {
      const token = url.searchParams.get("syncToken");
      if (token && state.expired) {
        state.expired = false;
        return { status: 410, body: null };
      }
      const items = [...events.values()].filter((e) =>
        token ? e.seq > Number(token) : e.status !== "cancelled",
      );
      // Two pages, so that paging is exercised as well.
      const second = url.searchParams.get("pageToken");
      return {
        status: 200,
        body: {
          summary: "owner@example.invalid",
          ...(second || items.length < 2
            ? {
                items: second ? items.slice(1) : items,
                nextSyncToken: String(seq),
              }
            : { items: items.slice(0, 1), nextPageToken: "2" }),
        },
      };
    }
    const current = events.get(id);
    if (method === "GET")
      return current
        ? { status: 200, body: current }
        : { status: 404, body: null };
    if (method === "POST") {
      const body = options.body as GoogleEvent;
      if (events.has(body.id)) return { status: 409, body: null };
      const created = put(body.id, body);
      if (state.loseNextCreate) {
        state.loseNextCreate = false;
        throw new Error("response lost");
      }
      return { status: 200, body: created };
    }
    const hook = state.beforeWrite;
    state.beforeWrite = undefined;
    hook?.();
    assert.ok(options.ifMatch, "conditional write");
    if (!events.has(id)) return { status: 404, body: null };
    if (events.get(id)!.etag !== options.ifMatch)
      return { status: 412, body: null };
    if (method === "DELETE") {
      put(id, { status: "cancelled" });
      return { status: 204, body: null };
    }
    return { status: 200, body: put(id, options.body as GoogleEvent) };
  };
  return {
    events,
    state,
    put,
    http,
    forget: (id: string) => events.delete(id),
  };
}

const setup = (
  { db, clock, cipher }: Parameters<Parameters<typeof harness>[1]>[0],
  immediate = false,
) => {
  const google = fakeGoogle(clock.now);
  const adapter = googleCalendar({
    clientId: "id",
    clientSecret: "secret",
    http: google.http,
  });
  const revoked: string[] = [];
  const provider = {
    ...adapter,
    connect: async (code: string) => ({
      refreshToken: "refresh-" + code,
      accountName: "owner@example.invalid",
    }),
    revoke: async (token: string) => {
      revoked.push(token);
      throw new Error("offline");
    },
  };
  const appointments = appointmentService({
    clock,
    cipher,
    listeners: [calendarListener(clock)],
  });
  const sync = calendarSync({ db, clock, cipher, appointments, provider });
  const errors: string[] = [];
  const scheduler = new SchedulerService(
    clock,
    () =>
      db.user.findFirst({
        select: { id: true, timeZone: true },
      }),
    {
      pollChanges: sync.pollChanges,
    },
    (job) => errors.push(job),
  );
  return {
    google,
    revoked,
    scheduler,
    errors,
    modules: [
      appointmentRoutes(
        appointments,
        immediate ? (owner) => scheduler.afterCalendarWrite(owner) : undefined,
      ),
      calendarRoutes({
        db,
        cipher,
        sync,
        provider,
        poll: (owner) => scheduler.poll(owner),
        notifications: false,
      }),
    ],
  };
};

test(
  "bağlı randevu kaydedilince, değişince ve silinince yenileme beklenmez",
  withDatabase,
  () =>
    harness(
      "2026-12-28T08:00:00Z",
      (base) => setup(base, true),
      async (t) => {
        const { call, google, scheduler, clock, errors, db } = t;
        const { body: account } = await call("post", "calendars", {
          provider: "GOOGLE",
          authCode: "immediate",
          client: "web",
        }).expect(200);
        const fields = {
          title: "Toplantı",
          start: "2026-12-30T10:00:00.000Z",
          end: "2026-12-30T11:00:00.000Z",
          location: "",
        };
        google.state.calls.length = 0;
        await call("post", "appointments", {
          id: randomUUID(),
          ...fields,
        }).expect(200);
        await scheduler.stop();
        assert.deepEqual(google.state.calls, []);
        const linked = { ...fields, calendarAccountId: account.id };
        const { body: created } = await call("post", "appointments", {
          id: randomUUID(),
          ...linked,
        }).expect(200);
        // Drain background work without triggering a manual poll.
        await scheduler.stop();
        assert.equal(google.events.size, 1);
        const eventId = [...google.events.keys()][0];
        assert.equal(google.events.get(eventId)?.summary, fields.title);
        const path = "appointments/" + created.id;
        clock.set("2026-12-28T08:01:00Z");
        const { body: edited } = await call("put", path, {
          ...linked,
          title: "Yeni başlık",
          updatedAt: created.updatedAt,
        }).expect(200);
        await scheduler.stop();
        assert.equal(google.events.get(eventId)?.summary, "Yeni başlık");
        const count = google.state.calls.length;
        await call("delete", path, { updatedAt: created.updatedAt }).expect(
          409,
        );
        await scheduler.stop();
        assert.equal(google.state.calls.length, count);
        clock.set("2026-12-28T08:02:00Z");
        await call("delete", path, { updatedAt: edited.updatedAt }).expect(204);
        await scheduler.stop();
        assert.equal(google.events.get(eventId)?.status, "cancelled");
        assert.deepEqual(errors, []);

        google.state.down = true;
        const id = randomUUID();
        await call("post", "appointments", { id, ...linked }).expect(200);
        await scheduler.stop();
        assert.deepEqual(errors, ["poll"]);
        const record = () =>
          db.syncRecord.findUniqueOrThrow({ where: { appointmentId: id } });
        assert.equal((await record()).status, "FAILED");
        google.state.down = false;
        await scheduler.tick();
        await scheduler.stop();
        assert.equal((await record()).pendingOperation, "NONE");
        assert.equal((await record()).status, "SYNCED");
        assert.equal(google.events.size, 2);
      },
    ),
);

test("PostgreSQL ile Google Calendar eşitlemesi", withDatabase, () =>
  harness("2026-12-28T08:00:00Z", setup, async (t) => {
    const { call, db, clock, google, revoked } = t;
    const { state, events, put } = google;
    const timed = (summary: string, from: string, extra = {}) => ({
      summary,
      start: { dateTime: from },
      end: { dateTime: new Date(Date.parse(from) + 3_600_000).toISOString() },
      ...extra,
    });
    let minute = 0;
    // Every step happens one minute later, so modification times are comparable.
    const next = () =>
      clock.set(new Date(Date.UTC(2026, 11, 28, 8, ++minute)).toISOString());
    const refresh = (status = 204) => {
      next();
      return call("post", "calendars/refresh").expect(status);
    };
    const list = async () =>
      (
        await call("get", "appointments?from=2026-12-28&to=2027-01-31").expect(
          200,
        )
      ).body as any[];
    const find = async (title: string) =>
      (await list()).find((a) => a.title === title);
    const notices = async () =>
      (await call("get", "calendars/notices").expect(200)).body as any[];
    const edit = (a: any, patch: object) => {
      next();
      return call("put", "appointments/" + a.id, {
        updatedAt: a.updatedAt,
        title: a.title,
        start: a.seriesStart,
        end: a.seriesEnd,
        location: a.location,
        ...patch,
      });
    };
    const remote = (title: string) =>
      [...events.values()].find(
        (e) => e.summary === title && e.status !== "cancelled",
      );

    // --- Connection and first import (FR-52, FR-56).
    put("lesson", timed("Ders", "2026-12-28T10:00:00Z"));
    put("gym_20261229T150000Z", {
      ...timed("Spor", "2026-12-29T15:00:00Z"),
      recurringEventId: "gym",
    });
    const connect = (authCode: string) =>
      call("post", "calendars", {
        provider: "GOOGLE",
        authCode,
        client: "web",
      });
    await call("post", "calendars", {
      provider: "OUTLOOK",
      authCode: "x",
      client: "web",
    }).expect(503);
    const { body: account } = await connect("one").expect(200);
    assert.equal(account.accountName, "owner@example.invalid");
    assert.ok(account.lastSyncedAt);
    assert.ok(!JSON.stringify(account).includes("refresh-"));
    const row = await db.calendarAccount.findFirstOrThrow();
    assert.ok(!Buffer.from(row.refreshTokenEnc).includes("refresh-one"));
    assert.equal((await list()).length, 2);
    assert.equal((await find("Ders")).calendarName, "owner@example.invalid");
    assert.equal((await find("Ders")).syncState, "SYNCED");
    // Connecting again and polling again create no duplicates.
    await connect("two").expect(200);
    await refresh();
    assert.equal(await db.calendarAccount.count(), 1);
    assert.equal((await list()).length, 2);
    await edit(await find("Spor"), {
      recurrence: { frequency: "DAILY", daysOfWeek: [] },
    }).expect(400);

    // --- Remote create, change and delete (FR-55).
    put("lesson", { summary: "Ders (yeni)" });
    put("exam", timed("Sınav", "2027-01-04T07:00:00Z"));
    await refresh();
    assert.ok(await find("Ders (yeni)"));
    assert.ok(await find("Sınav"));
    put("exam", { status: "cancelled" });
    await refresh();
    assert.equal(await find("Sınav"), undefined);
    assert.equal(await db.syncRecord.count(), 2);

    // --- Local create, change and delete (FR-54); no echo comes back.
    const local = async (title: string, extra = {}) => {
      next();
      return (
        await call("post", "appointments", {
          id: randomUUID(),
          title,
          start: "2026-12-30T10:00:00.000Z",
          end: "2026-12-30T11:00:00.000Z",
          location: "",
          calendarAccountId: account.id,
          ...extra,
        }).expect(200)
      ).body;
    };
    assert.equal((await local("Toplantı")).syncState, "PENDING");
    await refresh();
    await refresh();
    assert.equal((await find("Toplantı")).syncState, "SYNCED");
    assert.equal(
      [...events.values()].filter((e) => e.summary === "Toplantı").length,
      1,
    );
    await edit(await find("Toplantı"), { title: "Toplantı 2" }).expect(200);
    await refresh();
    assert.ok(remote("Toplantı 2"));
    const moved = await find("Toplantı 2");
    await call("delete", "appointments/" + moved.id, {
      updatedAt: moved.updatedAt,
    }).expect(204);
    await refresh();
    assert.equal(remote("Toplantı 2"), undefined);
    assert.equal(await db.syncRecord.count(), 2);

    // An unsent appointment that is deleted never reaches the provider.
    const unsent = await local("Vazgeçilen");
    state.calls.length = 0;
    await call("delete", "appointments/" + unsent.id, {
      updatedAt: unsent.updatedAt,
    }).expect(204);
    await refresh();
    assert.deepEqual(state.calls, ["GET"]);

    // --- Outage (FR-58): local data and the queue stay, then everything is sent.
    state.down = true;
    await local("Çevrimdışı");
    await refresh(502);
    assert.equal((await find("Çevrimdışı")).syncState, "FAILED");
    assert.equal(
      (
        await db.syncRecord.findFirstOrThrow({
          where: { status: "FAILED" },
        })
      ).retryCount,
      1,
    );
    state.down = false;
    await refresh();
    assert.equal((await find("Çevrimdışı")).syncState, "SYNCED");

    // --- The response of a create is lost: the retry finds the same event.
    state.loseNextCreate = true;
    await local("Belirsiz");
    await refresh(502);
    // The owner edits it before the uncertain create is settled.
    await edit(await find("Belirsiz"), { title: "Belirsiz 2" }).expect(200);
    await refresh();
    assert.equal(
      [...events.values()].filter((e) => e.summary?.startsWith("Belirsiz"))
        .length,
      1,
    );
    assert.ok(remote("Belirsiz 2"));
    // The same with a local deletion: the event must not stay behind.
    state.loseNextCreate = true;
    const lost = await local("Kayıp");
    await refresh(502);
    const uncertain = await db.syncRecord.findFirstOrThrow({
      where: { appointmentId: lost.id },
    });
    assert.ok(uncertain.createPayloadEnc);
    await call("delete", "appointments/" + lost.id, {
      updatedAt: lost.updatedAt,
    }).expect(204);
    await refresh();
    assert.equal(remote("Kayıp"), undefined);
    assert.deepEqual(await notices(), []);

    // --- Conflicts (FR-57): the most recent change wins and the owner is informed.
    const id = "lesson";
    await edit(await find("Ders (yeni)"), { title: "Yerel" }).expect(200);
    next();
    put(id, { summary: "Uzak" });
    await refresh();
    assert.ok(await find("Uzak"));
    let [n] = await notices();
    assert.deepEqual(
      [n.outcome, n.title, n.replaced.title],
      ["REMOTE_KEPT", "Yerel", "Yerel"],
    );
    await call("delete", "calendars/notices/" + n.id).expect(204);
    next();
    put(id, { summary: "Uzak 2" });
    const stale = await find("Uzak");
    await edit(stale, { title: "Yerel 2" }).expect(200);
    await refresh();
    assert.equal(events.get(id)!.summary, "Yerel 2");
    [n] = await notices();
    assert.deepEqual([n.outcome, n.replaced.title], ["LOCAL_KEPT", "Uzak 2"]);
    await call("delete", "calendars/notices/" + n.id).expect(204);

    // 412: the event changes between reading and writing. It is compared again.
    await edit(await find("Yerel 2"), { title: "Yerel 3" }).expect(200);
    state.beforeWrite = () => {
      next();
      put(id, { summary: "Araya giren" });
    };
    await refresh();
    assert.equal(events.get(id)!.summary, "Araya giren");
    assert.ok(await find("Araya giren"));
    await call("delete", "calendars/notices/" + (await notices())[0].id).expect(
      204,
    );

    // A newer remote edit restores a locally deleted appointment.
    const doomed = await find("Araya giren");
    await call("delete", "appointments/" + doomed.id, {
      updatedAt: doomed.updatedAt,
    }).expect(204);
    next();
    put(id, { summary: "Geri geldi" });
    await refresh();
    assert.ok(await find("Geri geldi"));
    [n] = await notices();
    assert.deepEqual([n.outcome, n.replaced], ["REMOTE_KEPT", null]);
    await call("delete", "calendars/notices/" + n.id).expect(204);

    // The event vanished without a deletion time: the owner decides.
    for (const choice of ["LOCAL", "REMOTE"] as const) {
      const title = "Karar " + choice;
      await local(title);
      await refresh();
      const event = remote(title)!;
      await edit(await find(title), { location: "Z10" }).expect(200);
      google.forget(event.id);
      await refresh();
      await refresh(); // Waits without repeating the notice.
      const open = await notices();
      assert.deepEqual(
        open.map((x) => x.outcome),
        ["UNRESOLVED"],
      );
      await call("delete", "calendars/notices/" + open[0].id).expect(404);
      await call("post", "calendars/notices/" + open[0].id, { choice }).expect(
        204,
      );
      await refresh();
      assert.equal(!!(await find(title)), choice === "LOCAL");
      assert.equal(!!remote(title), choice === "LOCAL");
      assert.deepEqual(await notices(), []);
    }

    // --- A series created in SPTM: occurrences are not imported as copies.
    const weekly = await local("Seri", {
      recurrence: {
        frequency: "WEEKLY",
        daysOfWeek: [3],
        endDate: "2027-01-13",
      },
    });
    await refresh();
    const master = remote("Seri")!;
    assert.deepEqual(master.recurrence, [
      "RRULE:FREQ=WEEKLY;BYDAY=WE;UNTIL=20270113T205959Z",
    ]);
    put(master.id, {
      recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=WE;UNTIL=20270106"],
    });
    put(master.id + "_20270106T100000Z", {
      ...timed("Seri", "2027-01-06T10:00:00Z"),
      recurringEventId: master.id,
    });
    await refresh();
    assert.deepEqual(
      (await list()).filter((a) => a.title === "Seri").map((a) => a.id),
      [weekly.id, weekly.id],
    );

    // --- An expired token (410): a full read also finds deletions that were missed.
    google.forget("gym_20261229T150000Z");
    state.expired = true;
    await refresh();
    assert.equal(await find("Spor"), undefined);

    // --- Withdrawn permission: polling stops, the appointments stay (SDD 3.7).
    state.revoked = true;
    await refresh(502);
    await refresh();
    const [stopped] = (await call("get", "calendars").expect(200)).body;
    assert.equal(stopped.needsReconnect, true);
    state.revoked = false;
    const { body: again } = await connect("three").expect(200);
    assert.equal(again.needsReconnect, false);

    // --- Disconnect keeps the appointments; a failing revocation does not matter.
    const count = (await list()).length;
    await call("delete", "calendars/" + account.id, {
      updatedAt: account.updatedAt,
    }).expect(409);
    await call("delete", "calendars/" + account.id, {
      updatedAt: again.updatedAt,
    }).expect(204);
    assert.deepEqual(revoked, ["refresh-three"]);
    assert.equal((await list()).length, count);
    assert.equal(await db.syncRecord.count(), 0);
    assert.equal((await find("Geri geldi")).calendarName, null);
  }),
);
