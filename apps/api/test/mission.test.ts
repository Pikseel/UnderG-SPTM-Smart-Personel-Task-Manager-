import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { missionRoutes } from "../src/modules/mission";
import { harness, withDatabase } from "./harness";

const start = "2026-12-28T08:00:00.000Z";
const setup = (deps: Parameters<typeof missionRoutes>[0]) => ({
  modules: [missionRoutes(deps)],
});
test(
  "FR-1–6: şifreli kayıtlar, eski sürümler ve taslak onayı",
  withDatabase,
  () =>
    harness(start, setup, async ({ call, db, clock }) => {
      const empty = (await call("get", "vision-board").expect(200)).body;
      assert.deepEqual(empty, {
        vision: null,
        progress: { goals: {}, missions: {} },
        roles: [],
        goals: [],
        missions: [],
      });
      const input = { text: "Gelecekteki vizyonum", updatedAt: null };
      await call("put", "vision", { ...input, ownerId: randomUUID() }).expect(
        400,
      );
      const { body: vision } = await call("put", "vision", input).expect(200);
      await call("put", "vision", input).expect(409);
      await call("put", "vision", {
        text: "Yeni vizyon",
        updatedAt: vision.updatedAt,
      }).expect(200);
      const path = "values/" + randomUUID();
      const value = {
        name: "Adalet",
        description: "Herkes için",
        visionId: vision.id,
        updatedAt: null,
      };
      await call("put", path, { ...value, visionId: randomUUID() }).expect(404);
      const { body: v } = await call("put", path, value).expect(200);
      const { body: edited } = await call("put", path, {
        ...value,
        name: "Eşitlik",
        updatedAt: v.updatedAt,
      }).expect(200);
      assert.deepEqual((await call("get", "vision")).body.values, [edited]);
      await call("delete", path, { updatedAt: v.updatedAt }).expect(409);
      await call("delete", path, { updatedAt: edited.updatedAt }).expect(204);
      const answers = ["Merak", "Bir kitap yazmak", "Okumayı sevdirmek"];
      await call("post", "missions/draft", { answers: [" "] }).expect(400);
      const { body: text } = await call("post", "missions/draft", {
        answers,
      }).expect(200);
      for (const answer of answers) assert.ok(text.includes(answer));
      assert.equal(await db.mission.count(), 0);
      const create = await Promise.all(
        [1, 2].map(() =>
          call("put", "missions/main", { text, updatedAt: null }),
        ),
      );
      assert.deepEqual(create.map((r) => r.status).sort(), [200, 409]);
      const {
        body: [main],
      } = await call("get", "missions").expect(200);
      const edit = { text: "İkinci misyon", updatedAt: main.updatedAt };
      clock.set("2026-12-28T08:05:00Z");
      const { body: second } = await call("put", "missions/main", edit).expect(
        200,
      );
      await call("put", "missions/main", edit).expect(409);
      await call("put", "missions/main", {
        ...edit,
        updatedAt: second.updatedAt,
      }).expect(200);
      await call("put", "missions/main", {
        text: "Üçüncü misyon",
        updatedAt: second.updatedAt,
      }).expect(200);
      const { body: history } = await call(
        "get",
        "missions/" + main.id + "/history",
      ).expect(200);
      assert.deepEqual(
        history.map((h: { text: string }) => h.text),
        [edit.text, text],
      );
      assert.equal(history[1].savedOn, start);
      assert.equal(history[0].savedOn, second.updatedAt);
      for (const row of [
        await db.vision.findFirstOrThrow(),
        await db.mission.findFirstOrThrow(),
        ...(await db.missionVersion.findMany()),
      ]) {
        assert.doesNotMatch(
          Buffer.from(row.statementEnc).toString(),
          /vizyon|misyon|Merak/,
        );
      }
    }),
);
test(
  "FR-7–11: hiyerarşi, rol bağlantıları ve vizyon panosu",
  withDatabase,
  () =>
    harness(start, setup, async ({ call }) => {
      const data = { text: "Öğren", updatedAt: null };
      const { body: root } = await call("put", "missions/main", data).expect(
        200,
      );
      const child = { ...data, parentMissionId: root.id, text: "Araştır" };
      const { body: sub } = await call(
        "put",
        "missions/" + randomUUID(),
        child,
      ).expect(200);
      const { body: leaf } = await call("put", "missions/" + randomUUID(), {
        ...child,
        parentMissionId: sub.id,
      }).expect(200);
      await call("put", "missions/" + sub.id, {
        ...child,
        parentMissionId: leaf.id,
        updatedAt: sub.updatedAt,
      }).expect(400);
      await call("delete", "missions/" + root.id, {
        updatedAt: root.updatedAt,
      }).expect(409);
      await call("delete", "missions/" + sub.id, {
        updatedAt: sub.updatedAt,
      }).expect(409);
      await call("delete", "missions/" + leaf.id, {
        updatedAt: leaf.updatedAt,
      }).expect(204);
      await call("put", "missions/" + sub.id, {
        ...child,
        text: "İncele",
        updatedAt: sub.updatedAt,
      }).expect(200);
      const role = { name: "Öğrenci", description: "", updatedAt: null };
      const { body: old } = await call(
        "put",
        "roles/" + randomUUID(),
        role,
      ).expect(200);
      const { body: newRole } = await call("put", "roles/" + old.id, {
        ...role,
        name: "Mentor",
        updatedAt: old.updatedAt,
      }).expect(200);
      await call("delete", "roles/" + old.id, {
        updatedAt: newRole.updatedAt,
      }).expect(204);
      const { body: r } = await call(
        "put",
        "roles/" + randomUUID(),
        role,
      ).expect(200);
      assert.deepEqual((await call("get", "roles")).body, [r]);
      const goal = {
        id: randomUUID(),
        missionId: sub.id,
        roleId: r.id,
        title: "Kitap",
        description: "Bir çalışma",
        targetDate: "2027-01-01",
      };
      await call("post", "goals", { ...goal, targetDate: "2027-02-29" }).expect(
        400,
      );
      await call("post", "goals", { ...goal, roleId: randomUUID() }).expect(
        404,
      );
      await call("post", "goals", goal).expect(200);
      await call("delete", "roles/" + r.id, { updatedAt: r.updatedAt }).expect(
        409,
      );
      const part = {
        ...goal,
        id: randomUUID(),
        parentGoalId: goal.id,
        title: "İlk bölüm",
        targetDate: "2026-12-31",
      };
      await call("post", "goals", { ...part, missionId: root.id }).expect(404);
      await call("post", "goals", part).expect(200);
      const { body: board } = await call("get", "vision-board").expect(200);
      assert.deepEqual(
        board.goals,
        (await call("get", "missions/" + sub.id + "/goals")).body,
      );
      assert.equal(board.goals[0].parentGoalId, goal.id);
      assert.equal(board.goals[1].targetDate, goal.targetDate);
      assert.equal(board.missions[1].text, "İncele");
      assert.deepEqual(board.roles, [r]);
      assert.doesNotMatch(JSON.stringify(board), /ownerId|statementEnc/);
    }),
);
