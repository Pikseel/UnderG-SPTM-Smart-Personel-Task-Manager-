import { useEffect, useState } from "react";
import type {
  Mission,
  VisionBoard,
  Role,
  Goal,
  MissionVersion,
} from "../contracts";
import { localDate } from "../contracts";
import type { ScreenProps } from "./index";
import { formatDay, formatDue, newId, useRunner } from "./planning";

type Kind =
  "vision" | "main" | "wizard" | "sub" | "value" | "role" | "goal" | "history";
const initial = {
  text: "",
  name: "",
  description: "",
  missionId: "",
  parentGoalId: "",
  roleId: "",
  targetDate: "",
  values: "",
  goals: "",
  future: "",
};
type Key = keyof typeof initial;
type Editor = typeof initial & {
  kind: Kind;
  id: string;
  updatedAt: string | null;
  draft?: boolean;
};
type Option = { id: string; label: string };
type Field = {
  key: Key;
  label: string;
  max?: number;
  long?: boolean;
  optional?: boolean;
  options?: Option[];
};
export type BoardAction = {
  title: string;
  press: () => void;
  primary?: boolean;
};
type Item = {
  id: string;
  title: string;
  description?: string;
  detail?: string;
  depth?: number;
  actions: BoardAction[];
};
type Section = {
  key: "vision" | "main" | "value" | "role" | "goal" | "log";
  title: string;
  empty: string;
  actions: BoardAction[];
  items: Item[];
};
const short = (s: string) => (s.length > 64 ? s.slice(0, 61) + "…" : s);

function tree<T extends { id: string }>(
  rows: T[],
  parent: (row: T) => string | null | undefined,
) {
  const groups = new Map<string, T[]>();
  const ids = new Set(rows.map((r) => r.id));
  for (const row of rows) {
    const id = parent(row);
    const key = id && ids.has(id) ? id : "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  const order: { row: T; depth: number }[] = [];
  const stack = (groups.get("") ?? [])
    .map((row) => ({ row, depth: 0 }))
    .reverse();
  while (stack.length) {
    const item = stack.pop()!;
    order.push(item);
    for (const row of (groups.get(item.row.id) ?? []).slice().reverse())
      stack.push({ row, depth: item.depth + 1 });
  }
  return order;
}

export function useMissionBoard({ api, session }: ScreenProps) {
  const runner = useRunner();
  const [board, setBoard] = useState<VisionBoard>();
  const [editor, setEditor] = useState<Editor>();
  const [history, setHistory] = useState<MissionVersion[]>([]);
  const [confirming, confirm] = useState(false);
  const [achievements, setAchievements] = useState<Goal[]>([]);
  const [archiving, setArchiving] = useState<Goal>();
  async function load() {
    const [next, log] = await Promise.all([
      api.call("getVisionBoard", undefined, undefined),
      api.call("getAchievements", undefined, undefined),
    ]);
    setBoard(next);
    setAchievements(log);
    setArchiving(undefined);
  }
  function transition(row: Goal, action: "complete" | "reopen" | "archive") {
    const { id, updatedAt } = row;
    return runner.run(
      async () => {
        if (action === "complete")
          await api.call(
            "completeGoal",
            { id },
            { updatedAt, date: localDate(new Date(), session.timeZone) },
          );
        else if (action === "reopen")
          await api.call("reopenGoal", { id }, { updatedAt });
        else
          await api.call("archiveGoal", { id }, { updatedAt, confirmed: true });
        await load();
      },
      action === "archive" ? "Başarı günlüğüne eklendi." : "Hedef güncellendi.",
    );
  }
  const refresh = () => runner.run(load);
  useEffect(() => {
    void refresh();
  }, [api]);
  const { vision, roles, missions, goals } = board ?? {
    vision: null,
    roles: [],
    missions: [],
    goals: [],
  };
  const main = missions.find((m) => m.isMain);
  const missionTree = tree(missions, (m) => m.parentMissionId);
  const goalTree = tree(goals, (g) => g.parentGoalId);
  function open(kind: Kind, data: Partial<Editor> = {}) {
    runner.setError("");
    confirm(false);
    setEditor({ ...initial, kind, id: newId(), updatedAt: null, ...data });
  }
  function close() {
    if (runner.busy) return;
    runner.setError("");
    setEditor(undefined);
  }
  function change(key: Key, value: string) {
    setEditor(
      (e) =>
        e && {
          ...e,
          [key]: value,
          ...(key === "missionId" ? { parentGoalId: "" } : {}),
        },
    );
    runner.setError("");
  }
  const editMission = (m: Mission) =>
    open(m.isMain ? "main" : "sub", {
      id: m.id,
      text: m.text,
      updatedAt: m.updatedAt,
      missionId: m.parentMissionId ?? "",
    });
  const previous = (m: Mission) =>
    runner.run(async () => {
      setHistory(await api.call("getMissionHistory", { id: m.id }, undefined));
      open("history", { text: m.text });
    });
  const named = (kind: "value" | "role", rows: Role[]): Item[] =>
    rows.map(({ id, name, description, updatedAt }) => ({
      id,
      title: name,
      description,
      actions: [
        {
          title: "Düzenle",
          press: () => open(kind, { id, name, description, updatedAt }),
        },
      ],
    }));
  const missionLabels = new Map(missions.map((m) => [m.id, short(m.text)]));
  const roleLabels = new Map(roles.map((r) => [r.id, r.name]));
  function goalItem(row: Goal, depth: number): Item {
    return {
      id: row.id,
      title: row.title,
      depth,
      description: row.description,
      detail: [
        formatDay(row.targetDate, { dateStyle: "medium" }),
        missionLabels.get(row.missionId),
        row.roleId && roleLabels.get(row.roleId),
        "Görev ilerlemesi %" + (board?.progress.goals[row.id] ?? 0),
        row.completedOn &&
          "Tamamlandı · " + formatDay(row.completedOn, { dateStyle: "medium" }),
      ]
        .filter(Boolean)
        .join(" · "),
      actions:
        archiving === row
          ? [
              {
                title: "Arşivlemeyi onayla",
                primary: true,
                press: () => transition(row, "archive"),
              },
              { title: "Vazgeç", press: () => setArchiving(undefined) },
            ]
          : row.completedOn
            ? [
                { title: "Yeniden aç", press: () => transition(row, "reopen") },
                { title: "Arşivle", press: () => setArchiving(row) },
              ]
            : [
                {
                  title: "+ Alt hedef",
                  press: () =>
                    open("goal", {
                      missionId: row.missionId,
                      parentGoalId: row.id,
                      roleId: row.roleId ?? "",
                    }),
                },
                {
                  title: "Bugün tamamladım",
                  press: () => transition(row, "complete"),
                },
              ],
    };
  }
  const sections: Section[] = [
    {
      key: "vision",
      title: "Vizyonum",
      empty: "Gelecekte nasıl bir hayat kurmak istiyorsun?",
      actions: [
        {
          title: vision ? "Düzenle" : "Vizyon yaz",
          primary: !vision,
          press: () =>
            open("vision", {
              text: vision?.text ?? "",
              updatedAt: vision?.updatedAt ?? null,
            }),
        },
      ],
      items: vision ? [{ id: vision.id, title: vision.text, actions: [] }] : [],
    },
    {
      key: "main",
      title: "Misyonum",
      empty: "Üç soruyla bir taslak hazırla veya kendi cümlelerinle başla.",
      actions: [
        {
          title: "Misyon sihirbazı",
          primary: !main,
          press: () =>
            open("wizard", {
              updatedAt: main?.updatedAt ?? null,
              values:
                vision?.values
                  .map((v) => v.name)
                  .join(", ")
                  .slice(0, 1500) ?? "",
            }),
        },
        ...(!main
          ? [{ title: "Kendim yazacağım", press: () => open("main") }]
          : []),
      ],
      items: missionTree.map(({ row, depth }) => ({
        id: row.id,
        title: row.text,
        detail: "Görev ilerlemesi %" + (board?.progress.missions[row.id] ?? 0),
        depth,
        actions: [
          { title: "Düzenle", press: () => editMission(row) },
          { title: "Geçmiş", press: () => previous(row) },
          {
            title: "+ Alt misyon",
            press: () => open("sub", { missionId: row.id }),
          },
        ],
      })),
    },
    {
      key: "value",
      title: "Değerlerim",
      empty: vision
        ? "Kararlarına yön veren değerleri ekle."
        : "Değerlerini eklemek için önce vizyonunu kaydet.",
      actions: vision ? [{ title: "+ Değer", press: () => open("value") }] : [],
      items: named("value", vision?.values ?? []),
    },
    {
      key: "role",
      title: "Yaşam rollerim",
      empty: "Öğrenci, arkadaş veya gönüllü gibi rollerini ekle.",
      actions: [{ title: "+ Rol", press: () => open("role") }],
      items: named("role", roles),
    },
    {
      key: "goal",
      title: "Uzun vadeli hedeflerim",
      empty: main
        ? "İlk hedefini bir misyona bağla ve hedef tarihini belirle."
        : "Hedef eklemek için önce misyonunu kaydet.",
      actions: main
        ? [
            {
              title: "+ Hedef",
              primary: true,
              press: () => open("goal", { missionId: main.id }),
            },
          ]
        : [],
      items: goalTree.map(({ row, depth }) => goalItem(row, depth)),
    },
    {
      key: "log",
      title: "Başarı günlüğü",
      empty: "Tamamlayıp arşivlediğin hedefler burada görünür.",
      actions: [],
      items: achievements.map((g) => ({
        id: g.id,
        title: g.title,
        description: g.description,
        detail: g.completedOn
          ? "Tamamlandı · " + formatDay(g.completedOn)
          : undefined,
        actions: [],
      })),
    },
  ];
  const titles: Record<Kind, string> = {
    vision: "Vizyonum",
    main: editor?.draft ? "Misyon taslağım" : "Ana misyon",
    wizard: "Misyon sihirbazı",
    history: "Misyon geçmişi",
    sub: "Alt misyon",
    value: "Kişisel değer",
    role: "Yaşam rolü",
    goal: "Yeni hedef",
  };
  function fields(e: Editor): Field[] {
    const text: Field = { key: "text", label: "Metin", long: true, max: 6000 };
    const description: Field = {
      key: "description",
      label: "Açıklama",
      long: true,
      max: 2000,
    };
    const missionOptions: Option[] = [];
    let skipDepth: number | undefined;
    for (const { row, depth } of missionTree) {
      if (row.id === e.id) {
        skipDepth = depth;
        continue;
      }
      if (skipDepth !== undefined && depth > skipDepth) continue;
      skipDepth = undefined;
      missionOptions.push({
        id: row.id,
        label: "↳ ".repeat(Math.min(depth, 4)) + short(row.text),
      });
    }
    switch (e.kind) {
      case "wizard":
        return [
          {
            key: "values",
            label: "1. Hangi değerler sana yön veriyor?",
            long: true,
            max: 1500,
          },
          {
            key: "goals",
            label: "2. Neleri başarmak istiyorsun?",
            long: true,
            max: 1500,
          },
          {
            key: "future",
            label: "3. Uzun vadede nasıl bir etki bırakmak istiyorsun?",
            long: true,
            max: 1500,
          },
        ];
      case "vision":
      case "main":
        return [text];
      case "sub":
        return [
          { key: "missionId", label: "Üst misyon", options: missionOptions },
          text,
        ];
      case "value":
      case "role":
        return [
          { key: "name", label: "Ad", max: 120 },
          { ...description, label: "Açıklama (isteğe bağlı)", optional: true },
        ];
      case "goal":
        return [
          { key: "name", label: "Hedef başlığı", max: 200 },
          description,
          { key: "targetDate", label: "Hedef tarihi", max: 10 },
          { key: "missionId", label: "Misyon", options: missionOptions },
          {
            key: "parentGoalId",
            label: "Üst hedef",
            optional: true,
            options: [
              { id: "", label: "Bağımsız hedef" },
              ...goals
                .filter((g) => g.missionId === e.missionId)
                .map((g) => ({ id: g.id, label: g.title })),
            ],
          },
          {
            key: "roleId",
            label: "Yaşam rolü",
            optional: true,
            options: [
              { id: "", label: "Rol seçilmedi" },
              ...roles.map((r) => ({ id: r.id, label: r.name })),
            ],
          },
        ];
      case "history":
        return [];
    }
  }
  const controls = editor ? fields(editor) : [];
  function save() {
    if (!editor || runner.busy) return;
    const e = editor;
    const blank = controls.find((f) => !f.optional && !e[f.key].trim());
    if (blank) return runner.setError("Lütfen bu alanı doldur: " + blank.label);
    if (e.kind === "goal" && !/^\d{4}-\d{2}-\d{2}$/.test(e.targetDate))
      return runner.setError("Tarihi YYYY-AA-GG biçiminde gir.");
    return runner.run(
      async () => {
        const { id, updatedAt, text, name, description, missionId } = e;
        switch (e.kind) {
          case "wizard": {
            const draft = await api.call("draftMission", undefined, {
              answers: [e.values, e.goals, e.future],
            });
            setEditor({ ...e, kind: "main", text: draft, draft: true });
            return;
          }
          case "vision":
            await api.call("saveVision", undefined, { updatedAt, text });
            break;
          case "main":
            await api.call("saveMission", undefined, { updatedAt, text });
            break;
          case "sub":
            await api.call(
              "saveSubMission",
              { id },
              { updatedAt, text, parentMissionId: missionId },
            );
            break;
          case "value":
            await api.call(
              "saveValue",
              { id },
              { updatedAt, name, description, visionId: vision!.id },
            );
            break;
          case "role":
            await api.call(
              "saveRole",
              { id },
              { updatedAt, name, description },
            );
            break;
          case "goal":
            await api.call("createGoal", undefined, {
              id,
              missionId,
              title: name,
              description,
              targetDate: e.targetDate,
              roleId: e.roleId || undefined,
              parentGoalId: e.parentGoalId || undefined,
            });
            break;
          case "history":
            return;
        }
        setEditor(undefined);
        await load();
      },
      e.kind === "wizard" ? "" : "Kaydedildi.",
    );
  }
  function remove() {
    if (!editor?.updatedAt || runner.busy) return;
    const { id, kind, updatedAt } = editor;
    return runner.run(async () => {
      if (kind === "role") await api.call("deleteRole", { id }, { updatedAt });
      else if (kind === "value")
        await api.call("deleteValue", { id }, { updatedAt });
      else if (kind === "sub")
        await api.call("deleteSubMission", { id }, { updatedAt });
      else return;
      setEditor(undefined);
      await load();
    }, "Silindi.");
  }
  return {
    ...runner,
    ready: !!board,
    refresh,
    sections,
    editor,
    close,
    change,
    save,
    controls,
    title: editor ? titles[editor.kind] : "",
    submit: editor?.kind === "wizard" ? "Taslak oluştur" : "Kaydet",
    canDelete:
      editor?.updatedAt && ["role", "value", "sub"].includes(editor.kind),
    confirming,
    confirm,
    remove,
    history: history.map((h) => ({
      ...h,
      date: formatDue(h.savedOn, session.timeZone),
    })),
  };
}
