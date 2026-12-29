import { useEffect, useState } from "react";
import {
  instantOf,
  localDate,
  wallClock,
  type InboxItem,
  type Task,
  type VisionBoard,
  type Note,
} from "../contracts";
import { RequestError, type ScreenProps } from "./index";
import { useRunner, newId, formatDue } from "./planning";

type Mode = "task" | "appointment" | "note" | "discard";
type Form = {
  mode: Mode;
  item?: InboxItem;
  id: string;
  title: string;
  missionId: string;
  goalId: string;
  date: string;
  start: string;
  end: string;
  location: string;
  preview?: Note | null;
};
type Key =
  "title" | "missionId" | "goalId" | "date" | "start" | "end" | "location";
type Field = {
  key: Key;
  label: string;
  max?: number;
  options?: { id: string; label: string }[];
};
export const modes: Record<Mode, string> = {
  task: "Görev",
  appointment: "Randevu",
  note: "Günlük not",
  discard: "Vazgeç",
};
export const choices = Object.keys(modes) as Mode[];
export function useMissionText({ api }: ScreenProps) {
  const [text, setText] = useState("");
  useEffect(() => {
    let active = true;
    api
      .call("getMissionTree", undefined, undefined)
      .then((rows) => {
        if (active) setText(rows.find((r) => r.isMain)?.text ?? "");
      })
      .catch(() => {
        if (active) setText("Misyon yüklenemedi.");
      });
    return () => {
      active = false;
    };
  }, [api]);
  return text;
}
function invalid(message: string): never {
  throw new RequestError(400, "INVALID", message);
}
function instant(date: string, hm: string, zone: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hm))
    invalid("Saati SS:DD biçiminde gir.");
  const result = instantOf(date, hm + ":00", zone);
  const wall = wallClock(result, zone);
  if (wall.day !== date || wall.time.slice(0, 5) !== hm)
    invalid("Bu yerel saat geçerli değil.");
  return result.toISOString();
}
export function useEntries({ api, session }: ScreenProps, taskList: boolean) {
  const runner = useRunner();
  const zone = session.timeZone;
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [board, setBoard] = useState<VisionBoard>();
  const [form, setForm] = useState<Form>();
  const [text, setText] = useState("");
  const [captureId, setCaptureId] = useState(newId);
  async function load() {
    const [next, list] = await Promise.all([
      api.call("getVisionBoard", undefined, undefined),
      taskList
        ? api.call("findTasks", undefined, { archived: false })
        : api.call("getInbox", undefined, undefined),
    ]);
    setBoard(next);
    if (taskList) setTasks(list as Task[]);
    else setInbox(list as InboxItem[]);
  }
  const refresh = () => runner.run(load);
  useEffect(() => {
    void refresh();
  }, [api, taskList]);
  const main = board?.missions.find((row) => row.isMain);
  function edit(value: string) {
    setText(value);
    setCaptureId(newId());
    runner.setError("");
  }
  async function capture(voice?: () => Promise<string>) {
    if (runner.busy) return;
    return runner.run(async () => {
      let value = text.trim(),
        id = captureId;
      if (voice) {
        let phrase: string;
        try {
          phrase = await voice();
        } catch {
          invalid(
            "Ses alınamadı. Konuşma tanıma desteğini ve iznini kontrol et.",
          );
        }
        if (!phrase.trim()) invalid("Sesli giriş iptal edildi.");
        value = [value, phrase.trim()].filter(Boolean).join(" ");
        id = newId();
        setText(value);
        setCaptureId(id);
      }
      if (!value || value.length > 200)
        invalid("1 ile 200 karakter arasında bir metin gir.");
      await api.call("capture", undefined, { id, text: value });
      edit("");
      await load();
    }, "Gelen kutusuna eklendi.");
  }
  function open(mode: Mode, item?: InboxItem) {
    runner.setError("");
    setForm({
      mode,
      item,
      id: newId(),
      title: item?.text ?? "",
      missionId: main?.id ?? "",
      goalId: "",
      location: "",
      date: localDate(new Date(), zone),
      start: "09:00",
      end: "10:00",
    });
  }
  function change(key: Key, value: string) {
    setForm(
      (old) =>
        old && {
          ...old,
          [key]: value,
          ...(key === "missionId" ? { goalId: "" } : {}),
          ...(key === "date" ? { preview: undefined } : {}),
        },
    );
    runner.setError("");
  }
  const fields: Field[] = [];
  if (form) {
    if (form.mode === "task" || form.mode === "appointment")
      fields.push({ key: "title", label: "Başlık", max: 200 });
    if (form.mode === "task") {
      fields.push(
        {
          key: "missionId",
          label: "Misyon",
          options: (board?.missions ?? []).map((m) => ({
            id: m.id,
            label: m.text.slice(0, 90),
          })),
        },
        {
          key: "goalId",
          label: "Hedef (isteğe bağlı)",
          options: [
            { id: "", label: "Hedef seçilmedi" },
            ...(board?.goals ?? [])
              .filter((g) => g.missionId === form.missionId)
              .map((g) => ({ id: g.id, label: g.title })),
          ],
        },
      );
    }
    if (form.mode === "appointment" || form.mode === "note")
      fields.push({ key: "date", label: "Tarih", max: 10 });
    if (form.mode === "appointment")
      fields.push(
        { key: "start", label: "Başlangıç", max: 5 },
        { key: "end", label: "Bitiş", max: 5 },
        { key: "location", label: "Konum (isteğe bağlı)", max: 300 },
      );
  }
  const preview = form?.mode === "note" && form.preview === undefined;
  function save() {
    if (!form || runner.busy) return;
    const f = form;
    return runner.run(
      async () => {
        const { item, id, missionId, goalId, date, mode } = f;
        const title = f.title.trim();
        if ((mode === "task" || mode === "appointment") && !title)
          invalid("Başlık zorunlu.");
        if (mode === "note" || mode === "appointment") {
          if (
            !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
            !Number.isFinite(Date.parse(date)) ||
            new Date(date).toISOString().slice(0, 10) !== date
          )
            invalid("Geçerli bir tarih gir (YYYY-AA-GG).");
        }
        if (mode === "task") {
          if (!missionId)
            invalid("Önce Vizyon ve hedefler ekranından ana misyonunu kaydet.");
          const task = { id, title, missionId, goalId: goalId || undefined };
          if (item)
            await api.call(
              "processItem",
              { id: item.id },
              { updatedAt: item.updatedAt, task },
            );
          else await api.call("createTask", undefined, task);
        } else if (item) {
          const params = { id: item.id },
            updatedAt = item.updatedAt;
          if (mode === "discard")
            await api.call("discardInboxItem", params, {
              updatedAt,
              confirmed: true,
            });
          if (mode === "appointment") {
            const start = instant(date, f.start, zone),
              end = instant(date, f.end, zone);
            if (end <= start) invalid("Bitiş saati başlangıçtan sonra olmalı.");
            await api.call("inboxAppointment", params, {
              updatedAt,
              appointment: { id, title, start, end, location: f.location },
            });
          }
          if (mode === "note") {
            if (f.preview === undefined) {
              const plan = await api.call("getDailyPlan", { date }, undefined);
              setForm({ ...f, preview: plan.note });
              return;
            }
            await api.call("inboxNote", params, {
              updatedAt,
              date,
              noteVersion: f.preview?.updatedAt ?? null,
              confirmed: !!f.preview,
            });
          }
        }
        setForm(undefined);
        await load();
      },
      preview
        ? ""
        : f.mode === "discard"
          ? "Gelen kutusundan kaldırıldı."
          : modes[f.mode] + " kaydedildi.",
    );
  }
  const submit = preview
    ? "Mevcut notu kontrol et"
    : form?.preview
      ? "Mevcut notun yerine kaydet"
      : form?.mode === "discard"
        ? "Kaydı sil"
        : "Kaydet";
  return {
    ...runner,
    main: main?.text,
    form,
    fields,
    open,
    change,
    save,
    submit,
    refresh,
    capture,
    edit,
    text,
    close: () => {
      if (!runner.busy) {
        setForm(undefined);
        runner.setError("");
      }
    },
    tasks: tasks.map((t) => ({
      ...t,
      details: [
        board?.missions.find((m) => m.id === t.missionId)?.text,
        board?.goals.find((g) => g.id === t.goalId)?.title,
      ]
        .filter(Boolean)
        .join(" · "),
    })),
    inbox: inbox.map((item) => ({
      ...item,
      when: formatDue(item.capturedAt, zone),
    })),
  };
}
