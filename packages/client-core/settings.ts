import { useEffect, useState } from "react";
import type {
  Settings,
  SettingsView,
  SettingFeature,
  ExportFile,
} from "../contracts";
import { type ScreenProps, RequestError } from "./index";

const featureLabels: Record<SettingFeature, string> = {
  prioritySuggestions: "Günlük öncelik önerileri",
  weeklySuggestions: "Haftalık plan önerileri",
  habitReminders: "Alışkanlık hatırlatmaları",
};
export const fields = [
  ["timeZone", "Saat dilimi", "text"],
  ["morningPlanningTime", "Günlük plan saati", "time"],
  ["weeklyReviewDay", "Haftalık değerlendirme günü", "day"],
  ["weeklyReviewTime", "Haftalık değerlendirme saati", "time"],
  ["taskLeadMinutes", "Görev hatırlatması (dk önce)", "number"],
  ["appointmentLeadMinutes", "Randevu hatırlatması (dk önce)", "number"],
] as const;
export const days = [
  "Pazartesi",
  "Salı",
  "Çarşamba",
  "Perşembe",
  "Cuma",
  "Cumartesi",
  "Pazar",
];
type Field = (typeof fields)[number][0];
type Form = Record<Field, string>;
const formFor = (s: Settings) =>
  Object.fromEntries(fields.map(([key]) => [key, String(s[key])])) as Form;
export function useSettings(
  { api, updateTimeZone }: ScreenProps,
  download: (archive: ExportFile) => Promise<boolean>,
) {
  const [saved, setSaved] = useState<SettingsView>();
  const [changes, setChanges] = useState<
    Partial<Pick<Settings, SettingFeature>>
  >({});
  const [form, setForm] = useState<Form>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [confirming, setConfirming] = useState(false);
  function accept(settings: SettingsView) {
    setChanges({});
    setSaved(settings);
    setForm(formFor(settings));
    updateTimeZone(settings.timeZone);
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setStatus("");
    setConfirming(false);
    try {
      await action();
    } catch (e) {
      setError(
        e instanceof RequestError
          ? e.message
          : "İşlem tamamlanamadı. Bağlantınızı ve dosya izinlerini kontrol edin.",
      );
    } finally {
      setBusy(false);
    }
  }
  function refresh() {
    return run(async () =>
      accept(await api.call("getSettings", undefined, undefined)),
    );
  }
  useEffect(() => {
    void refresh();
  }, [api]);
  function set(key: Field, value: string) {
    setForm((current) => current && { ...current, [key]: value });
    setStatus("");
    setError("");
    setConfirming(false);
  }
  const switches = (saved?.supportedFeatures ?? []).map((key) => ({
    key,
    label: featureLabels[key],
    value: changes[key] ?? saved![key],
    toggle: (value: boolean) => {
      setChanges((old) => ({ ...old, [key]: value }));
      setStatus("");
      setError("");
      setConfirming(false);
    },
  }));
  function save() {
    if (!saved || !form) return;
    return run(async () => {
      const {
        timeZone,
        morningPlanningTime,
        weeklyReviewDay,
        weeklyReviewTime,
        taskLeadMinutes,
        appointmentLeadMinutes,
      } = form;
      if (
        ![taskLeadMinutes, appointmentLeadMinutes].every(
          (s) => /^\d{1,5}$/.test(s) && Number(s) <= 10080,
        )
      ) {
        setError("Ön süreler 0 ile 10080 dakika arasında olmalı.");
        return;
      }
      if (
        ![morningPlanningTime, weeklyReviewTime].every((s) =>
          /^([01]\d|2[0-3]):[0-5]\d$/.test(s),
        )
      ) {
        setError("Saatleri 08:30 biçiminde girin.");
        return;
      }
      try {
        new Intl.DateTimeFormat("tr", { timeZone: timeZone.trim() });
      } catch {
        setError("Geçerli bir saat dilimi girin. Örneğin Europe/Istanbul.");
        return;
      }
      const { supportedFeatures: _, ...values } = saved;
      accept(
        await api.call("saveSettings", undefined, {
          ...values,
          ...changes,
          timeZone: timeZone.trim(),
          morningPlanningTime,
          weeklyReviewDay: Number(weeklyReviewDay),
          weeklyReviewTime,
          taskLeadMinutes: Number(taskLeadMinutes),
          appointmentLeadMinutes: Number(appointmentLeadMinutes),
        }),
      );
      setStatus("Ayarlar kaydedildi.");
    });
  }
  const dirty =
    !!saved &&
    !!form &&
    (switches.some((s) => s.value !== saved[s.key]) ||
      fields.some(([key]) => form[key] !== String(saved[key])));
  return {
    form,
    switches,
    busy,
    error,
    status,
    refresh,
    set,
    save,
    dirty,
    confirming,
    setConfirming,
    exportData: () =>
      run(async () => {
        if (await download(await api.call("exportData", undefined, undefined)))
          setStatus("JSON dosyası hazır.");
      }),
    remove: () => {
      if (saved && confirming)
        return run(() => api.removeAccount(saved.updatedAt));
    },
  };
}
