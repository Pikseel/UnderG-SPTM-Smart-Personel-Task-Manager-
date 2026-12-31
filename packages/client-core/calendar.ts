import { useEffect, useRef, useState } from "react";
import {
  instantOf,
  localDate,
  wallClock,
  type Appointment,
  type AppointmentData,
  type AppointmentSync,
  type CalendarAccount,
  type Connect,
  type DeviceData,
  type Frequency,
  type Integrations,
  type Mission,
  type SyncNotice,
  type SyncOutcome,
} from "../contracts";
import type { ScreenProps } from "./index";
import {
  addDays,
  formatDay,
  formatTime,
  newId,
  unavailable,
  useRunner,
  weekOf,
} from "./planning";

// Shared state of CalendarView (SS-8, SS-9). Web and Android render the same hook.
export function mainMissionText(missions: Mission[] | null): string {
  return missions?.find((mission) => mission.isMain)?.text ?? "";
}

export type CalendarView = "day" | "week" | "month";
export const viewLabels: Record<CalendarView, string> = {
  day: "Gün",
  week: "Hafta",
  month: "Ay",
};
export const dayNames = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
export const syncLabels: Record<AppointmentSync, string> = {
  NONE: "",
  SYNCED: "✓ Eşitlendi",
  PENDING: "Eşitleniyor…",
  FAILED: "Eşitlenemedi, yeniden denenecek",
};
// Read local status only. The server schedules Google calls and retries.
export function syncCheckDelay(items: Appointment[], attempt: number) {
  if (items.some((a) => a.syncState === "PENDING"))
    return Math.min(1000 * 2 ** attempt, 30_000);
  return items.some((a) => a.syncState === "FAILED") ? 30_000 : null;
}
export const outcomeLabels: Record<SyncOutcome, string> = {
  LOCAL_KEPT: "SPTM'deki daha yeni değişiklik korundu.",
  REMOTE_KEPT: "Takvimdeki daha yeni değişiklik korundu.",
  UNRESOLVED:
    "Etkinlik takvimden silinmiş, sen de burada değiştirmiştin. Hangisi kalsın?",
};

const midnight = "00:00:00.000";
export type AppointmentForm = {
  id: string;
  updatedAt: string | null;
  title: string;
  location: string;
  allDay: boolean;
  startDay: string;
  startTime: string;
  // Inclusive for an all-day appointment.
  endDay: string;
  endTime: string;
  frequency: Frequency | "";
  daysOfWeek: number[];
  endDate: string;
  missionId: string;
  calendarAccountId: string;
};
export function toForm(a: Appointment, zone: string): AppointmentForm {
  const start = wallClock(new Date(a.seriesStart), zone);
  const end = wallClock(new Date(a.seriesEnd), zone);
  const allDay = start.time === midnight && end.time === midnight;
  return {
    id: a.id,
    updatedAt: a.updatedAt,
    title: a.title,
    location: a.location,
    allDay,
    startDay: start.day,
    startTime: allDay ? "09:00" : start.time.slice(0, 5),
    endDay: allDay ? addDays(end.day, -1) : end.day,
    endTime: allDay ? "10:00" : end.time.slice(0, 5),
    frequency: a.recurrence?.frequency ?? "",
    daysOfWeek: a.recurrence?.daysOfWeek ?? [],
    endDate: a.recurrence?.endDate ?? "",
    missionId: a.missionId ?? "",
    calendarAccountId: a.calendarAccountId ?? "",
  };
}
// Returns a message for the owner when the form cannot be sent.
export function fromForm(
  f: AppointmentForm,
  zone: string,
): AppointmentData | string {
  if (!f.title.trim()) return "Bir başlık yaz.";
  const isDay = (d: string) =>
    /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d + "T00:00:00Z"));
  const isTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  if (!isDay(f.startDay) || !isDay(f.endDay)) return "Tarihleri kontrol et.";
  if (!f.allDay && (!isTime(f.startTime) || !isTime(f.endTime)))
    return "Saatleri 14:30 biçiminde yaz.";
  const at = (day: string, time: string) =>
    instantOf(day, f.allDay ? midnight : time + ":00.000", zone).toISOString();
  const start = at(f.startDay, f.startTime);
  const end = at(f.allDay ? addDays(f.endDay, 1) : f.endDay, f.endTime);
  if (end <= start) return "Bitiş, başlangıçtan sonra olmalı.";
  if (f.frequency === "WEEKLY" && !f.daysOfWeek.length)
    return "Tekrar için en az bir gün seç.";
  if (f.frequency && f.endDate && !isDay(f.endDate))
    return "Tekrarın bitiş tarihini kontrol et.";
  return {
    id: f.id,
    title: f.title.trim(),
    location: f.location.trim(),
    start,
    end,
    missionId: f.missionId || null,
    calendarAccountId: f.calendarAccountId || null,
    recurrence: f.frequency
      ? {
          frequency: f.frequency,
          daysOfWeek: f.frequency === "WEEKLY" ? f.daysOfWeek : [],
          ...(f.endDate ? { endDate: f.endDate } : {}),
        }
      : null,
  };
}
export function viewRange(view: CalendarView, date: string) {
  if (view === "day") return { from: date, to: date };
  if (view === "week") {
    const from = weekOf(date);
    return { from, to: addDays(from, 6) };
  }
  const first = date.slice(0, 7) + "-01";
  // The 28th plus four days is always in the next month.
  const last = addDays(
    addDays(first.slice(0, 8) + "28", 4).slice(0, 8) + "01",
    -1,
  );
  return { from: weekOf(first), to: addDays(weekOf(last), 6) };
}
// Appointments that touch a day; one that ends at midnight does not touch the next day.
export function onDay(all: Appointment[], day: string, zone: string) {
  const from = instantOf(day, midnight, zone).toISOString();
  const to = instantOf(addDays(day, 1), midnight, zone).toISOString();
  return all.filter((a) => a.start < to && a.end > from);
}
export function timeLabel(a: Appointment, day: string, zone: string) {
  const from = instantOf(day, midnight, zone).toISOString();
  const to = instantOf(addDays(day, 1), midnight, zone).toISOString();
  if (a.start <= from && a.end >= to) return "Tüm gün";
  const start = a.start < from ? "…" : formatTime(a.start, zone);
  const end = a.end > to ? "…" : formatTime(a.end, zone);
  return start + "–" + end;
}

export function useCalendar({ api, session }: ScreenProps) {
  const zone = session.timeZone;
  const today = localDate(new Date(), zone);
  const [view, setView] = useState<CalendarView>("week");
  const [date, setDate] = useState(today);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [accounts, setAccounts] = useState<CalendarAccount[]>([]);
  const [notices, setNotices] = useState<SyncNotice[]>([]);
  const [integrations, setIntegrations] = useState<Integrations>();
  const [missions, setMissions] = useState<Mission[] | null>(null);
  const [form, setForm] = useState<AppointmentForm | null>(null);
  const [selected, setSelected] = useState<Appointment | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [note, setNote] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [disconnecting, setDisconnecting] = useState<CalendarAccount | null>(
    null,
  );
  const r = useRunner();
  const range = viewRange(view, date);
  // Only the newest request may fill the screen after fast navigation.
  const request = useRef(0);
  async function load() {
    const current = ++request.current;
    const [list, acc, open] = await Promise.all([
      api.call("getAppointments", undefined, range),
      api.call("getAccounts", undefined, undefined),
      api.call("getSyncNotices", undefined, undefined),
    ]);
    if (current !== request.current) return;
    setAppointments(list);
    // Keep unsaved edits and the version used for conflict detection intact.
    setSelected((previous) => {
      if (!previous) return null;
      const latest = list.find((item) => item.id === previous.id);
      return latest && latest.syncState !== previous.syncState
        ? { ...previous, syncState: latest.syncState }
        : previous;
    });
    setAccounts(acc);
    setNotices(open);
  }
  useEffect(() => {
    void r.run(load);
    return () => {
      request.current++;
    };
  }, [api, range.from, range.to]);
  const checks = useRef(0);
  useEffect(() => {
    if (r.busy) {
      checks.current = 0;
      return;
    }
    const delay = syncCheckDelay(appointments, checks.current);
    if (delay === null) {
      checks.current = 0;
      return;
    }
    let cancelled = false;
    let timer = setTimeout(check, delay);
    async function check() {
      checks.current++;
      try {
        await load();
      } catch {
        // A lost connection must not turn a committed save into a failed save.
        if (!cancelled) timer = setTimeout(check, 30_000);
      }
    }
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, range.from, range.to, appointments, r.busy]);
  useEffect(() => {
    void r.run(async () => {
      setIntegrations(await api.call("getIntegrations", undefined, undefined));
      setMissions(
        await api
          .call("getMissionTree", undefined, undefined)
          .catch((e) => (unavailable(e) ? null : Promise.reject(e))),
      );
    });
  }, [api]);
  function close() {
    setForm(null);
    setSelected(null);
    setDeleting(false);
    setNote("");
    setFollowUp("");
  }
  // Runs a write and shows the stored state again.
  const change = (work: () => Promise<unknown>, done: string) =>
    r.run(async () => {
      await work();
      await load();
    }, done);
  function shift(n: number) {
    setDate((d) => {
      if (view !== "month") return addDays(d, view === "week" ? 7 * n : n);
      const [y, m] = d.split("-").map(Number);
      return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
    });
  }
  const days: string[] = [];
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) days.push(d);
  const short: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" };
  return {
    ...r,
    zone,
    today,
    view,
    setView,
    date,
    setDate,
    shift,
    days,
    heading:
      view === "day"
        ? formatDay(date)
        : view === "week"
          ? formatDay(range.from, short) + " – " + formatDay(range.to, short)
          : formatDay(date, { month: "long", year: "numeric" }),
    on: (day: string) => onDay(appointments, day, zone),
    accounts,
    notices,
    integrations,
    missions,
    form,
    selected,
    deleting,
    setDeleting,
    note,
    setNote,
    followUp,
    setFollowUp,
    disconnecting,
    setDisconnecting,
    close,
    startNew(day = date) {
      close();
      setForm({
        id: newId(),
        updatedAt: null,
        title: "",
        location: "",
        allDay: false,
        startDay: day,
        startTime: "09:00",
        endDay: day,
        endTime: "10:00",
        frequency: "",
        daysOfWeek: [],
        endDate: "",
        missionId: "",
        calendarAccountId: "",
      });
    },
    open(a: Appointment) {
      close();
      setSelected(a);
      setForm(toForm(a, zone));
    },
    edit: (patch: Partial<AppointmentForm>) =>
      setForm((f) => {
        if (!f) return f;
        const next = { ...f, ...patch };
        // Moving the start past the end moves the end as well.
        if (patch.startDay && next.endDay < next.startDay)
          next.endDay = next.startDay;
        if (patch.frequency === "WEEKLY" && !next.daysOfWeek.length)
          next.daysOfWeek = [
            ((new Date(next.startDay + "T00:00:00Z").getUTCDay() + 6) % 7) + 1,
          ];
        return next;
      }),
    toggleDay: (day: number) =>
      setForm(
        (f) =>
          f && {
            ...f,
            daysOfWeek: f.daysOfWeek.includes(day)
              ? f.daysOfWeek.filter((d) => d !== day)
              : [...f.daysOfWeek, day].sort(),
          },
      ),
    save() {
      if (!form) return;
      const data = fromForm(form, zone);
      if (typeof data === "string") return r.setError(data);
      return change(async () => {
        const { id, ...rest } = data;
        if (form.updatedAt)
          await api.call(
            "updateAppointment",
            { id },
            { ...rest, updatedAt: form.updatedAt },
          );
        else await api.call("createAppointment", undefined, data);
        close();
      }, "Randevu kaydedildi.");
    },
    remove: () =>
      selected &&
      change(async () => {
        await api.call(
          "deleteAppointment",
          { id: selected.id },
          { updatedAt: selected.updatedAt },
        );
        close();
      }, "Randevu silindi."),
    // FR-49: a note is stored at once, separately from the form.
    addNote: () =>
      selected &&
      note.trim() &&
      change(async () => {
        const saved = await api.call(
          "addAppointmentNote",
          { id: selected.id },
          { id: newId(), text: note.trim() },
        );
        setSelected((s) => s && { ...s, notes: [...s.notes, saved] });
        setNote("");
      }, "Not eklendi."),
    // FR-50 requires both the task module (SS-6) and a mission.
    addFollowUp: (missionId: string) =>
      selected &&
      followUp.trim() &&
      r.run(async () => {
        await api.call("createTask", undefined, {
          id: newId(),
          missionId,
          appointmentId: selected.id,
          title: followUp.trim(),
        });
        setFollowUp("");
      }, "Takip görevi oluşturuldu."),
    refresh: () =>
      r.run(async () => {
        try {
          if (accounts.some((a) => !a.needsReconnect))
            await api.call("pollChanges", undefined, undefined);
        } finally {
          await load();
        }
      }, "Takvim yenilendi."),
    // `authorize` opens the Google consent screen; null means the owner cancelled it.
    connect: (
      client: Connect["client"],
      authorize: () => Promise<string | null>,
    ) =>
      r.run(async () => {
        const authCode = await authorize();
        if (!authCode) return;
        await api.call("connectAccount", undefined, {
          provider: "GOOGLE",
          authCode,
          client,
        });
        await load();
      }),
    disconnect: (a: CalendarAccount) =>
      change(async () => {
        await api.call(
          "disconnectAccount",
          { id: a.id },
          { updatedAt: a.updatedAt },
        );
        setDisconnecting(null);
        close();
      }, "Takvim bağlantısı kaldırıldı. Randevular SPTM'de duruyor."),
    dismiss: (n: SyncNotice) =>
      change(() => api.call("dismissSyncNotice", { id: n.id }, undefined), ""),
    resolve: (n: SyncNotice, choice: "LOCAL" | "REMOTE") =>
      change(
        () => api.call("resolveSyncNotice", { id: n.id }, { choice }),
        "Seçimin kaydedildi.",
      ),
  };
}
export type CalendarState = ReturnType<typeof useCalendar>;

// Platform part of notifications: permission, token, and where it was remembered.
export interface PushGateway {
  // The token this device registered before, without asking for permission.
  current(): Promise<string | null>;
  // Null when the owner refuses the permission.
  enable(): Promise<DeviceData | null>;
  disable(): Promise<void>;
}
export function useNotifications(
  { api }: ScreenProps,
  gateway: PushGateway | null,
) {
  const [token, setToken] = useState<string | null>(null);
  const r = useRunner();
  useEffect(() => {
    void r.run(async () => setToken((await gateway?.current()) ?? null));
  }, [gateway]);
  return {
    ...r,
    enabled: !!token,
    enable: () =>
      r.run(async () => {
        const device = await gateway!.enable();
        if (!device) {
          r.setError("Bildirim izni verilmedi. İzni ayarlardan açabilirsin.");
          return;
        }
        await api.call("registerDevice", undefined, device);
        setToken(device.token);
      }),
    disable: () =>
      token &&
      r.run(async () => {
        await api.call("unregisterDevice", undefined, { token });
        await gateway!.disable();
        setToken(null);
      }, "Bu cihazda bildirimler kapatıldı."),
  };
}
