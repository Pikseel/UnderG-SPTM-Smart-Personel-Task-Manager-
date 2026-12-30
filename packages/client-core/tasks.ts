import { useEffect, useRef, useState } from "react";
import {
  instantOf,
  localDate,
  wallClock,
  type ChecklistItem,
  type Context,
  type Goal,
  type Mission,
  type Note,
  type Task,
  type TaskData,
  type TaskFilter,
  type TaskStatus,
  type TimeEntry,
} from "../contracts";
import type { ScreenProps } from "./index";
import { addDays, newId, unavailable, useRunner } from "./planning";

// Shared state of TaskForm, TaskListView and QuadrantView (SS-6). Web and Android render
// the same hook; only the components differ.
export const statusLabels: Record<TaskStatus, string> = {
  NOT_STARTED: "Başlanmadı",
  IN_PROGRESS: "Devam ediyor",
  COMPLETED: "Tamamlandı",
  DEFERRED: "Ertelendi",
};
export const statuses = Object.keys(statusLabels) as TaskStatus[];

// FR-25: the quadrant is derived from importance and urgency and is never stored.
export type Quadrant = 1 | 2 | 3 | 4;
export const quadrants: Quadrant[] = [1, 2, 3, 4];
export const quadrantLabels: Record<Quadrant, string> = {
  1: "Q1 · Önemli ve acil",
  2: "Q2 · Önemli, acil değil",
  3: "Q3 · Acil, önemli değil",
  4: "Q4 · Önemli de acil de değil",
};
export function quadrantOf(t: Pick<Task, "importance" | "urgency">): Quadrant {
  if (t.importance) return t.urgency ? 1 : 2;
  return t.urgency ? 3 : 4;
}

export type TaskView = "list" | "quadrant";
export const taskViewLabels: Record<TaskView, string> = {
  list: "Liste",
  quadrant: "Matris",
};
export type DueFilter = "" | "overdue" | "today" | "week";
export const dueLabels: Record<DueFilter, string> = {
  "": "Tüm tarihler",
  overdue: "Tarihi geçen",
  today: "Bugün",
  week: "Önümüzdeki 7 gün",
};
export type TaskFilters = {
  missionId: string;
  contextId: string;
  due: DueFilter;
  // "" is the Master Task List: neither completed nor archived.
  status: TaskStatus | "ARCHIVED" | "";
  next: boolean;
  q: string;
};
export const noFilters: TaskFilters = {
  missionId: "",
  contextId: "",
  due: "",
  status: "",
  next: false,
  q: "",
};
export function toFilter(f: TaskFilters, today: string): TaskFilter {
  const due = {
    "": {},
    overdue: { dueTo: addDays(today, -1) },
    today: { dueFrom: today, dueTo: today },
    week: { dueFrom: today, dueTo: addDays(today, 6) },
  }[f.due];
  return {
    ...(f.missionId && { missionId: f.missionId }),
    ...(f.contextId && { contextId: f.contextId }),
    ...(f.status === "ARCHIVED"
      ? { archived: true }
      : f.status && { status: f.status }),
    ...(f.next && { isNextAction: true }),
    ...(f.q.trim() && { q: f.q.trim() }),
    ...due,
  };
}
// Subtasks follow their parent; one whose parent is not shown stays at the top level.
export function arrange(tasks: Task[]) {
  const shown = new Set(tasks.map((t) => t.id));
  const rows: { task: Task; depth: number }[] = [];
  const add = (parent: string | null, depth: number) => {
    for (const task of tasks) {
      const above =
        task.parentTaskId && shown.has(task.parentTaskId)
          ? task.parentTaskId
          : null;
      if (above !== parent) continue;
      rows.push({ task, depth });
      add(task.id, depth + 1);
    }
  };
  add(null, 0);
  return rows;
}
// The task and everything below it.
export function subtreeIds(tasks: Task[], id: string) {
  const below = new Set([id]);
  for (let size = 0; size !== below.size;) {
    size = below.size;
    for (const t of tasks)
      if (t.parentTaskId && below.has(t.parentTaskId)) below.add(t.id);
  }
  return below;
}
// Tasks that can hold `id`: everything except itself and the tasks below it.
export function parentChoices(tasks: Task[], id: string) {
  const below = subtreeIds(tasks, id);
  return tasks.filter((t) => !below.has(t.id));
}
// The open form after `gone` tasks were archived or deleted. The form of another task
// keeps its unsaved text and only loses a parent that no longer exists.
export function formWithout(form: TaskForm | null, gone: Set<string>) {
  if (!form || gone.has(form.id)) return null;
  return gone.has(form.parentTaskId) ? { ...form, parentTaskId: "" } : form;
}
export const missionTitle = (m: Mission) => m.text.split("\n")[0];

export type TaskForm = {
  id: string;
  updatedAt: string | null;
  title: string;
  description: string;
  missionId: string;
  goalId: string;
  parentTaskId: string;
  dueDay: string;
  dueTime: string;
  location: string;
  importance: boolean;
  urgency: boolean;
  effort: string;
  status: TaskStatus;
  deferredUntil: string;
  isNextAction: boolean;
  contextIds: string[];
};
export const emptyTask = (missionId = "", parentTaskId = ""): TaskForm => ({
  id: newId(),
  updatedAt: null,
  title: "",
  description: "",
  missionId,
  goalId: "",
  parentTaskId,
  dueDay: "",
  dueTime: "",
  location: "",
  importance: false,
  urgency: false,
  effort: "",
  status: "NOT_STARTED",
  deferredUntil: "",
  isNextAction: false,
  contextIds: [],
});
export function taskToForm(t: Task, zone: string): TaskForm {
  const due = t.dueDateTime ? wallClock(new Date(t.dueDateTime), zone) : null;
  return {
    id: t.id,
    updatedAt: t.updatedAt,
    title: t.title,
    description: t.description,
    missionId: t.missionId,
    goalId: t.goalId ?? "",
    parentTaskId: t.parentTaskId ?? "",
    dueDay: due?.day ?? "",
    dueTime: due?.time.slice(0, 5) ?? "",
    location: t.location,
    importance: t.importance,
    urgency: t.urgency,
    effort: t.estimatedEffortMin ? String(t.estimatedEffortMin) : "",
    status: t.status,
    deferredUntil: t.deferredUntil ?? "",
    isNextAction: t.isNextAction,
    contextIds: t.contextIds,
  };
}
export const isDay = (d: string) =>
  /^\d{4}-\d\d-\d\d$/.test(d) &&
  !Number.isNaN(Date.parse(d + "T00:00:00Z")) &&
  addDays(d, 0) === d;
// Returns a message for the owner when the form cannot be sent.
export function taskFromForm(
  f: TaskForm,
  zone: string,
): Omit<TaskData, "id"> | string {
  if (!f.title.trim()) return "Göreve bir başlık yaz.";
  if (!f.missionId) return "Görev için bir misyon veya alt misyon seç.";
  if (f.dueTime && !f.dueDay) return "Saat için bir son tarih de seç.";
  if (f.dueDay && !isDay(f.dueDay)) return "Son tarihi YYYY-AA-GG yaz.";
  if (f.dueTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(f.dueTime))
    return "Saati 14:30 biçiminde yaz.";
  if (f.effort && !/^\d{1,5}$/.test(f.effort))
    return "Tahmini süreyi dakika olarak yaz.";
  if (f.status === "DEFERRED" && !isDay(f.deferredUntil))
    return "Erteleme için bir tarih seç.";
  return {
    title: f.title.trim(),
    description: f.description,
    missionId: f.missionId,
    goalId: f.goalId || null,
    parentTaskId: f.parentTaskId || null,
    // A day without a time is due at the end of that day.
    dueDateTime: f.dueDay
      ? instantOf(
          f.dueDay,
          (f.dueTime || "23:59") + ":00.000",
          zone,
        ).toISOString()
      : null,
    location: f.location.trim(),
    importance: f.importance,
    urgency: f.urgency,
    estimatedEffortMin: Number(f.effort || 0),
    status: f.status,
    deferredUntil: f.status === "DEFERRED" ? f.deferredUntil : null,
    isNextAction: f.isNextAction,
    contextIds: f.contextIds,
  };
}

export type TaskDetails = {
  steps: ChecklistItem[];
  notes: Note[];
  time: TimeEntry[];
  subtasks: Task[];
};
export type TaskConfirmation = {
  action: "archive" | "delete";
  task: Task;
  hasSubtasks: boolean;
};

export function useTasks({ api, session }: ScreenProps) {
  const zone = session.timeZone;
  const today = localDate(new Date(), zone);
  const [view, setView] = useState<TaskView>("list");
  const [filters, setFilters] = useState(noFilters);
  const [tasks, setTasks] = useState<Task[]>([]);
  // The Master Task List, for choosing a parent and naming it.
  const [open, setOpen] = useState<Task[]>([]);
  // undefined while loading, null while the mission module is not available.
  const [missions, setMissions] = useState<Mission[] | null>();
  const [contexts, setContexts] = useState<Context[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [form, setForm] = useState<TaskForm | null>(null);
  const [details, setDetails] = useState<TaskDetails | null>(null);
  const [confirming, setConfirming] = useState<TaskConfirmation | null>(null);
  const r = useRunner();
  // Only the newest request may fill the screen after fast filter changes.
  const request = useRef(0);
  async function load() {
    const current = ++request.current;
    const [found, all] = await Promise.all([
      api.call("findTasks", undefined, toFilter(filters, today)),
      api.call("findTasks", undefined, {}),
    ]);
    if (current !== request.current) return;
    setTasks(found);
    setOpen(all);
  }
  useEffect(() => {
    // Typing in the search field waits for a short pause.
    const timer = setTimeout(() => void r.run(load), filters.q ? 300 : 0);
    return () => clearTimeout(timer);
  }, [api, filters]);
  useEffect(() => {
    void r.run(async () => {
      const [ctx, tree] = await Promise.all([
        api.call("getContexts", undefined, undefined),
        api
          .call("getMissionTree", undefined, undefined)
          .catch((e) => (unavailable(e) ? null : Promise.reject(e))),
      ]);
      setContexts(ctx);
      setMissions(tree);
    });
  }, [api]);
  // FR-20: only the goals of the selected mission are offered.
  const missionId = form?.missionId;
  useEffect(() => {
    let active = true;
    setGoals([]);
    if (missionId)
      api
        .call("getGoals", { id: missionId }, undefined)
        .then((all) => active && setGoals(all.filter((g) => !g.archivedOn)))
        .catch((e) => {
          if (active && !unavailable(e))
            r.setError("Misyonun hedefleri alınamadı.");
        });
    return () => {
      active = false;
    };
  }, [api, missionId]);

  async function loadDetails(id: string) {
    const [steps, notes, time, subtasks] = await Promise.all([
      api.call("getChecklist", { id }, undefined),
      api.call("getTaskNotes", { id }, undefined),
      api.call("getTimeEntries", { id }, undefined),
      api.call("findTasks", undefined, { parentTaskId: id }),
    ]);
    setDetails({ steps, notes, time, subtasks });
  }
  function close() {
    setForm(null);
    setDetails(null);
  }
  // Runs a write and shows the stored state again.
  const change = (work: () => Promise<unknown>, done: string) =>
    r.run(async () => {
      await work();
      await load();
    }, done);
  // `saved` clears the input, so a failed request does not lose the typed text.
  const detail = (
    work: (id: string) => Promise<unknown>,
    done: string,
    saved?: () => void,
  ) =>
    form &&
    r.run(async () => {
      await work(form.id);
      saved?.();
      await loadDetails(form.id);
    }, done);
  return {
    ...r,
    zone,
    today,
    view,
    setView,
    filters,
    setFilter: (patch: Partial<TaskFilters>) =>
      setFilters((f) => ({ ...f, ...patch })),
    clearFilters: () => setFilters(noFilters),
    filtered: JSON.stringify(filters) !== JSON.stringify(noFilters),
    tasks,
    open,
    missions,
    contexts,
    goals,
    form,
    details,
    confirming,
    missionName: (id: string) => {
      const m = missions?.find((x) => x.id === id);
      return m ? missionTitle(m) : "";
    },
    contextName: (id: string) => contexts.find((c) => c.id === id)?.name ?? "",
    refresh: () => r.run(load),
    startNew: (parent?: { id: string; missionId: string }) => {
      const only = missions?.length === 1 ? missions[0].id : "";
      setDetails(null);
      setForm(
        parent
          ? emptyTask(parent.missionId, parent.id)
          : emptyTask(filters.missionId || only),
      );
    },
    select: (t: Task) =>
      r.run(async () => {
        setForm(taskToForm(t, zone));
        setDetails(null);
        await loadDetails(t.id);
      }),
    edit: (patch: Partial<TaskForm>) =>
      setForm(
        (f) =>
          f && {
            ...f,
            ...patch,
            // A goal belongs to one mission, so another mission clears it.
            ...(patch.missionId && patch.missionId !== f.missionId
              ? { goalId: "" }
              : {}),
          },
      ),
    toggleContext: (id: string) =>
      setForm(
        (f) =>
          f && {
            ...f,
            contextIds: f.contextIds.includes(id)
              ? f.contextIds.filter((c) => c !== id)
              : [...f.contextIds, id],
          },
      ),
    close,
    save: () => {
      if (!form) return;
      const data = taskFromForm(form, zone);
      if (typeof data === "string") return r.setError(data);
      const { id, updatedAt } = form;
      return change(
        async () => {
          if (updatedAt)
            await api.call("updateTask", { id }, { ...data, updatedAt });
          else await api.call("createTask", undefined, { ...data, id });
          close();
        },
        updatedAt ? "Görev kaydedildi." : "Görev oluşturuldu.",
      );
    },
    complete: (t: Task) =>
      change(async () => {
        const { id, updatedAt } = await api.call(
          "completeTask",
          { id: t.id },
          { updatedAt: t.updatedAt, date: today },
        );
        // An open form of this task keeps its text and can still be saved.
        setForm((f) =>
          f?.id === id
            ? { ...f, updatedAt, status: "COMPLETED", deferredUntil: "" }
            : f,
        );
      }, "Görev tamamlandı."),
    // FR-35: the question names the subtasks when there are any.
    ask: (action: TaskConfirmation["action"], task: Task) =>
      r.run(async () => {
        const below = await Promise.all(
          [false, true].map((archived) =>
            api.call("findTasks", undefined, {
              parentTaskId: task.id,
              archived,
            }),
          ),
        );
        setConfirming({ action, task, hasSubtasks: below.flat().length > 0 });
      }),
    dismiss: () => setConfirming(null),
    confirm: () => {
      if (!confirming) return;
      const { action, task } = confirming;
      setConfirming(null);
      return change(
        async () => {
          await api.call(
            action === "archive" ? "archiveTask" : "deleteTask",
            { id: task.id },
            { updatedAt: task.updatedAt, confirmed: true },
          );
          const gone = subtreeIds([...open, ...tasks], task.id);
          const next = formWithout(form, gone);
          setForm(next);
          if (!next) setDetails(null);
        },
        action === "archive" ? "Görev arşivlendi." : "Görev silindi.",
      );
    },
    addContext: (name: string, done: () => void) =>
      r.run(async () => {
        const saved = await api.call("createContext", undefined, {
          id: newId(),
          name: name.trim(),
        });
        setContexts((all) => [...all, saved]);
        setForm((f) => f && { ...f, contextIds: [...f.contextIds, saved.id] });
        done();
      }, "Bağlam eklendi."),
    addStep: (text: string, saved: () => void) =>
      detail(
        (id) =>
          api.call(
            "saveChecklistItem",
            { id, itemId: newId() },
            {
              updatedAt: null,
              text: text.trim(),
              done: false,
              position:
                Math.max(-1, ...(details?.steps ?? []).map((s) => s.position)) +
                1,
            },
          ),
        "Adım eklendi.",
        saved,
      ),
    toggleStep: (s: ChecklistItem) =>
      detail(
        (id) =>
          api.call(
            "saveChecklistItem",
            { id, itemId: s.id },
            {
              updatedAt: s.updatedAt,
              text: s.text,
              position: s.position,
              done: !s.done,
            },
          ),
        "",
      ),
    removeStep: (s: ChecklistItem) =>
      detail(
        (id) =>
          api.call(
            "deleteChecklistItem",
            { id, itemId: s.id },
            { updatedAt: s.updatedAt },
          ),
        "Adım silindi.",
      ),
    addNote: (text: string, saved: () => void) =>
      detail(
        (id) =>
          api.call("addTaskNote", { id }, { id: newId(), text: text.trim() }),
        "Not eklendi.",
        saved,
      ),
    recordTime: (date: string, minutes: string, saved: () => void) => {
      const durationMin = Number(minutes);
      if (!isDay(date) || date > today)
        return r.setError("Bugün veya daha önceki bir tarih seç.");
      if (!Number.isInteger(durationMin) || durationMin < 1)
        return r.setError("Süreyi dakika olarak yaz.");
      return detail(
        (id) =>
          api.call("recordTime", { id }, { id: newId(), date, durationMin }),
        "Süre kaydedildi.",
        saved,
      );
    },
  };
}
export type TasksState = ReturnType<typeof useTasks>;
export const confirmText = ({ action, task, hasSubtasks }: TaskConfirmation) =>
  `“${task.title}”${hasSubtasks ? " ve altındaki tüm görevler" : ""} ` +
  (action === "archive"
    ? "arşivlenecek. Listelerden çıkar, raporlarda kalır ve yeniden düzenlenemez."
    : "notları ve süre kayıtlarıyla kalıcı olarak silinecek. Bu işlem geri alınamaz.");
