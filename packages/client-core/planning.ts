import { useEffect, useState } from "react";
import {
  localDate,
  type DailyEntry,
  type DailyPlan,
  type Habit,
  type HabitData,
  type HabitGrid,
  type KeyTask,
  type PriorityClass,
  type Role,
  type Suggestion,
  type Task,
  type WeeklyPlan,
  type WeeklyReview,
  type WeekSummary,
} from "../contracts";
import { RequestError, type ScreenProps } from "./index";

// Shared state for DailyPlanView, HabitTrackerView, WeeklyPlanView and WeeklyReviewView.
// Web and Android render the same hooks; only the components differ.

export function addDays(day: string, n: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}
export function weekOf(day: string) {
  const weekday = (new Date(day + "T00:00:00Z").getUTCDay() + 6) % 7;
  return addDays(day, -weekday);
}
export function formatDay(
  day: string,
  options: Intl.DateTimeFormatOptions = { dateStyle: "full" },
) {
  return new Intl.DateTimeFormat("tr-TR", {
    ...options,
    timeZone: "UTC",
  }).format(new Date(day + "T00:00:00Z"));
}
export function formatTime(instant: string, timeZone: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    timeStyle: "short",
    timeZone,
  }).format(new Date(instant));
}
// Client-generated IDs make a retried create idempotent. Hermes on Android has no
// crypto.randomUUID, so fall back to a random version 4 UUID.
export function newId(): string {
  const native = (globalThis as { crypto?: { randomUUID?: () => string } })
    .crypto;
  if (native?.randomUUID) return native.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const n = Math.floor(Math.random() * 16);
    return (c === "x" ? n : (n & 3) | 8).toString(16);
  });
}
export function formatDue(instant: string, timeZone: string) {
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone,
  }).format(new Date(instant));
}
export function formatMinutes(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && h + " sa", (m || !h) && m + " dk"].filter(Boolean).join(" ");
}
export const totalMinutes = (s: WeekSummary) =>
  s.timeByMission.reduce((sum, m) => sum + m.minutes, 0);
export const classes: PriorityClass[] = ["A", "B", "C"];
export const classLabels: Record<PriorityClass, string> = {
  A: "A · Hayati",
  B: "B · Önemli",
  C: "C · İsteğe bağlı",
};
// A missing optional service (501) is not an error for the screen: the feature is hidden.
export const unavailable = (e: unknown) =>
  e instanceof RequestError && e.status === 501;
const message = (e: unknown) =>
  e instanceof RequestError
    ? e.message
    : "İşlem tamamlanamadı. Bağlantınızı kontrol edin.";
export function useRunner() {
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  async function run(action: () => Promise<void>, done = "") {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await action();
      setStatus(done);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, status, run, setError };
}

export function useDailyPlan({ api, session }: ScreenProps) {
  const today = localDate(new Date(), session.timeZone);
  const [date, setDate] = useState(today);
  const [plan, setPlan] = useState<DailyPlan>();
  const [note, setNote] = useState("");
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [warning, setWarning] = useState<DailyEntry | null>(null);
  const r = useRunner();
  const editable = date >= today;
  async function load(day = date) {
    const next = await api.call("getDailyPlan", { date: day }, undefined);
    setPlan(next);
    setNote(next.note?.text ?? "");
    setWarning(null);
    setSuggestions(
      day >= today
        ? await api
            .call("suggestPriorities", { date: day }, undefined)
            .catch((e) => {
              if (unavailable(e)) return [];
              throw e;
            })
        : [],
    );
    setTasks(
      day >= today
        ? await api
            .call("findTasks", undefined, { archived: false })
            .catch((e) => (unavailable(e) ? null : Promise.reject(e)))
        : null,
    );
  }
  useEffect(() => {
    void r.run(() => load(date));
  }, [api, date]);
  const listed = new Set(plan?.entries.map((e) => e.taskId));
  const candidates = (tasks ?? []).filter(
    (t) =>
      !listed.has(t.id) &&
      t.status !== "COMPLETED" &&
      !(t.deferredUntil && t.deferredUntil > date),
  );
  function nextRank(cls: PriorityClass, except?: string) {
    const ranks = (plan?.entries ?? [])
      .filter((e) => e.priorityClass === cls && e.id !== except)
      .map((e) => e.rank ?? 0);
    return Math.max(0, ...ranks) + 1;
  }
  const prioritize = (entry: DailyEntry, cls: PriorityClass, rank: number) =>
    r.run(async () => {
      await api.call(
        "prioritize",
        { id: entry.id },
        { updatedAt: entry.updatedAt, priorityClass: cls, rank },
      );
      await load();
    }, "Öncelik kaydedildi.");
  // Moving swaps rank with the neighbour in the same class (FR-40, FR-41).
  function move(entry: DailyEntry, direction: -1 | 1) {
    const same = (plan?.entries ?? []).filter(
      (e) => e.priorityClass === entry.priorityClass,
    );
    const i = same.findIndex((e) => e.id === entry.id);
    const other = same[i + direction];
    if (!other || !entry.priorityClass) return;
    return r.run(async () => {
      const a = entry.rank ?? i + 1;
      const b = other.rank ?? i + 1 + direction;
      const swapped = a === b ? b + direction : b;
      await api.call(
        "prioritize",
        { id: entry.id },
        {
          updatedAt: entry.updatedAt,
          priorityClass: entry.priorityClass!,
          rank: swapped,
        },
      );
      await api.call(
        "prioritize",
        { id: other.id },
        {
          updatedAt: other.updatedAt,
          priorityClass: other.priorityClass!,
          rank: a,
        },
      );
      await load();
    });
  }
  function complete(entry: DailyEntry, confirmed = false) {
    return r.run(async () => {
      // FR-44: ask before finishing a B/C task while an A task is still open.
      if (!confirmed && entry.priorityClass !== "A") {
        const openA = await api.call("hasUnfinishedA", { date }, undefined);
        if (openA) {
          setWarning(entry);
          return;
        }
      }
      setWarning(null);
      await api.call(
        "completeTask",
        { id: entry.taskId },
        { updatedAt: entry.task.updatedAt, date },
      );
      await load();
    });
  }
  return {
    ...r,
    today,
    date,
    setDate,
    plan,
    editable,
    note,
    setNote,
    tasks,
    candidates,
    suggestions,
    warning,
    dismissWarning: () => setWarning(null),
    refresh: () => r.run(() => load()),
    shift: (n: number) => setDate((d) => addDays(d, n)),
    nextRank,
    prioritize,
    move,
    complete,
    addTask: (taskId: string) =>
      r.run(async () => {
        await api.call("addTask", { date }, { taskId });
        await load();
      }, "Görev listeye eklendi."),
    saveNote: () =>
      r.run(async () => {
        const saved = await api.call(
          "saveDailyNote",
          { date },
          { updatedAt: plan?.note?.updatedAt ?? null, text: note },
        );
        setPlan((p) => p && { ...p, note: saved });
      }, "Not kaydedildi."),
    // FR-43: a suggestion changes the list only after the user accepts it.
    acceptSuggestion: (s: Suggestion) => {
      const entry = plan?.entries.find((e) => e.taskId === s.taskId);
      if (!entry) return;
      setSuggestions((all) => all.filter((x) => x !== s));
      return prioritize(entry, "A", nextRank("A", entry.id));
    },
    rejectSuggestion: (s: Suggestion) =>
      setSuggestions((all) => all.filter((x) => x !== s)),
    taskTitle: (id: string) =>
      plan?.entries.find((e) => e.taskId === id)?.task.title ??
      tasks?.find((t) => t.id === id)?.title ??
      "Görev",
  };
}

export const emptyHabit = (startDate: string): HabitData => ({
  updatedAt: null,
  name: "",
  type: "BUILD",
  targetDaysPerWeek: 7,
  startDate,
  reminderTime: null,
});
export function monthDays(month: string) {
  const days: string[] = [];
  for (let d = month + "-01"; d.startsWith(month); d = addDays(d, 1))
    days.push(d);
  return days;
}
export function useHabits({ api, session }: ScreenProps) {
  const today = localDate(new Date(), session.timeZone);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [grid, setGrid] = useState<HabitGrid>({ habits: [], checks: [] });
  const [editing, setEditing] = useState<{
    id: string;
    data: HabitData;
  } | null>(null);
  const [deleting, setDeleting] = useState<Habit | null>(null);
  const r = useRunner();
  const load = async (m = month) =>
    setGrid(await api.call("getMonth", { month: m }, undefined));
  useEffect(() => {
    void r.run(() => load(month));
  }, [api, month]);
  const check = (habitId: string, date: string) =>
    grid.checks.find((c) => c.habitId === habitId && c.date === date);
  function shiftMonth(n: number) {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(d.toISOString().slice(0, 7));
  }
  // FR-62: completion rate over the days since the start date in the shown month.
  function rate(habit: Habit) {
    const days = monthDays(month).filter(
      (d) => d >= habit.startDate && d <= today,
    );
    if (!days.length) return null;
    const done = days.filter((d) => check(habit.id, d)?.done).length;
    return Math.round((done / days.length) * 100);
  }
  return {
    ...r,
    today,
    month,
    shiftMonth,
    days: monthDays(month),
    grid,
    check,
    rate,
    editing,
    deleting,
    setDeleting,
    startNew: () => setEditing({ id: newId(), data: emptyHabit(today) }),
    edit: (h: Habit) => {
      const { id, ...data } = h;
      setEditing({ id, data });
    },
    change: (patch: Partial<HabitData>) =>
      setEditing((e) => e && { ...e, data: { ...e.data, ...patch } }),
    cancel: () => setEditing(null),
    save: () =>
      editing &&
      r.run(async () => {
        await api.call("saveHabit", { id: editing.id }, editing.data);
        setEditing(null);
        await load();
      }, "Alışkanlık kaydedildi."),
    remove: (h: Habit) =>
      r.run(async () => {
        await api.call("deleteHabit", { id: h.id }, { updatedAt: h.updatedAt });
        setDeleting(null);
        await load();
      }, "Alışkanlık silindi."),
    // FR-61: send the target state with the last version, so a retry cannot toggle twice.
    toggle: (habitId: string, date: string) =>
      r.run(async () => {
        const current = check(habitId, date);
        const saved = await api.call(
          "toggleCheck",
          { id: habitId, date },
          { updatedAt: current?.updatedAt ?? null, done: !current?.done },
        );
        setGrid((g) => ({
          ...g,
          checks: [
            ...g.checks.filter(
              (c) => !(c.habitId === habitId && c.date === date),
            ),
            { ...saved, habitId, date },
          ],
        }));
      }),
  };
}

export type RetroForm = Pick<
  WeeklyReview,
  "wentWell" | "wentBadly" | "proudOf"
>;
export const retroFields: [keyof RetroForm, string][] = [
  ["wentWell", "Bu hafta ne iyi gitti?"],
  ["wentBadly", "Ne kötü gitti?"],
  ["proudOf", "Neyle gurur duyuyorsun?"],
];
export function useWeek({ api, session, navigate }: ScreenProps) {
  const today = localDate(new Date(), session.timeZone);
  const [week, setWeek] = useState(weekOf(today));
  const [plan, setPlan] = useState<WeeklyPlan>();
  const [keyTasks, setKeyTasks] = useState<KeyTask[]>([]);
  const [summary, setSummary] = useState<WeekSummary>();
  const [review, setReview] = useState<WeeklyReview | null>(null);
  const [form, setForm] = useState<RetroForm>({
    wentWell: "",
    wentBadly: "",
    proudOf: "",
  });
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const r = useRunner();
  const optional = <T>(p: Promise<T>, fallback: T) =>
    p.catch((e) => (unavailable(e) ? fallback : Promise.reject(e)));
  async function load(w = week) {
    const [p, s, rv] = await Promise.all([
      api.call("getWeeklyPlan", { week: w }, undefined),
      api.call("getWeekSummary", { week: w }, undefined),
      api
        .call("getRetrospective", { week: w }, undefined)
        .catch((e) =>
          e instanceof RequestError && e.status === 404
            ? null
            : Promise.reject(e),
        ),
    ]);
    setPlan(p);
    setKeyTasks(
      p.keyTasks.map(({ taskId, roleId, plannedDate }) => ({
        taskId,
        roleId,
        ...(plannedDate ? { plannedDate } : {}),
      })),
    );
    setSummary(s);
    setReview(rv);
    setForm(
      rv
        ? {
            wentWell: rv.wentWell,
            wentBadly: rv.wentBadly,
            proudOf: rv.proudOf,
          }
        : { wentWell: "", wentBadly: "", proudOf: "" },
    );
    const [ro, ta, su] = await Promise.all([
      optional(api.call("getRoles", undefined, undefined), null),
      optional(api.call("findTasks", undefined, { archived: false }), null),
      optional(api.call("suggestNextWeek", { week: w }, undefined), []),
    ]);
    setRoles(ro);
    setTasks(ta);
    setSuggestions(su);
  }
  useEffect(() => {
    void r.run(() => load(week));
  }, [api, week]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const title = (taskId: string) =>
    plan?.keyTasks.find((k) => k.taskId === taskId)?.title ??
    tasks?.find((t) => t.id === taskId)?.title ??
    "Görev";
  const roleName = (roleId: string) =>
    roles?.find((x) => x.id === roleId)?.name ??
    plan?.keyTasks.find((k) => k.roleId === roleId)?.roleName ??
    "Rol";
  const dirty =
    JSON.stringify(keyTasks) !==
    JSON.stringify(
      plan?.keyTasks.map(({ taskId, roleId, plannedDate }) => ({
        taskId,
        roleId,
        ...(plannedDate ? { plannedDate } : {}),
      })) ?? [],
    );
  return {
    ...r,
    today,
    week,
    days,
    shift: (n: number) => setWeek((w) => addDays(w, 7 * n)),
    plan,
    keyTasks,
    dirty,
    summary,
    review,
    form,
    roles,
    tasks,
    suggestions,
    title,
    roleName,
    candidates: (tasks ?? []).filter(
      (t) =>
        t.status !== "COMPLETED" && !keyTasks.some((k) => k.taskId === t.id),
    ),
    setAnswer: (key: keyof RetroForm, value: string) =>
      setForm((f) => ({ ...f, [key]: value })),
    addKeyTask: (taskId: string, roleId: string) =>
      setKeyTasks((k) =>
        k.some((x) => x.taskId === taskId) ? k : [...k, { taskId, roleId }],
      ),
    planOn: (taskId: string, plannedDate: string) =>
      setKeyTasks((k) =>
        k.map((x) => {
          if (x.taskId !== taskId) return x;
          const { plannedDate: _, ...rest } = x;
          return plannedDate ? { ...rest, plannedDate } : rest;
        }),
      ),
    removeKeyTask: (taskId: string) =>
      setKeyTasks((k) => k.filter((x) => x.taskId !== taskId)),
    savePlan: () =>
      plan &&
      r.run(async () => {
        await api.call(
          "saveWeeklyPlan",
          { week },
          { updatedAt: plan.updatedAt, keyTasks },
        );
        await load();
      }, "Haftalık plan kaydedildi."),
    saveReview: () =>
      r.run(async () => {
        const saved = await api.call(
          "saveRetrospective",
          { week },
          { updatedAt: review?.updatedAt ?? null, ...form },
        );
        setReview(saved);
      }, "Değerlendirme kaydedildi."),
    // FR-70: a next-week suggestion joins the plan only when the user accepts it.
    acceptSuggestion: (s: Suggestion, roleId: string) => {
      setSuggestions((all) => all.filter((x) => x !== s));
      setKeyTasks((k) =>
        k.some((x) => x.taskId === s.taskId)
          ? k
          : [...k, { taskId: s.taskId, roleId }],
      );
    },
    rejectSuggestion: (s: Suggestion) =>
      setSuggestions((all) => all.filter((x) => x !== s)),
    // FR-69: revisiting the mission opens the existing mission editor.
    openMission: () => navigate("mission"),
    refresh: () => r.run(() => load()),
  };
}
