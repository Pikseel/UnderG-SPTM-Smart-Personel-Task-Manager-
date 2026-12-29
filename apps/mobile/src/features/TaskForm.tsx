import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import {
  missionTitle,
  parentChoices,
  statuses,
  statusLabels,
  type TaskForm as Form,
  type TasksState,
} from "../../../../packages/client-core/tasks";
import {
  formatDay,
  formatDue,
  formatMinutes,
} from "../../../../packages/client-core/planning";
import type { Task, TaskStatus } from "../../../../packages/contracts";
import { Button, Card, ui } from "./ui";

export function Field({
  label,
  value,
  onChange,
  multiline = false,
  ...rest
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
  placeholder?: string;
  maxLength?: number;
  keyboardType?: "number-pad" | "numbers-and-punctuation";
}) {
  return (
    <View style={{ gap: 6, flexGrow: 1 }}>
      <Text style={ui.subtitle}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor="#5d6f67"
        multiline={multiline}
        style={[ui.input, multiline && ui.multiline]}
        value={value}
        onChangeText={onChange}
        {...rest}
      />
    </View>
  );
}
// The tick marks the selection together with the colour.
export function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (v: string) => void;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={ui.subtitle}>{label}</Text>
      <View style={ui.row}>
        {options.map(([key, title]) => (
          <Button
            key={key}
            title={(key === value ? "✓ " : "") + title}
            label={label + ": " + title}
            kind={key === value ? "selected" : "plain"}
            onPress={() => onChange(key)}
          />
        ))}
      </View>
    </View>
  );
}
export function Toggle({
  title,
  on,
  onPress,
}: {
  title: string;
  on: boolean;
  onPress: () => unknown;
}) {
  return (
    <Button
      title={(on ? "☑ " : "☐ ") + title}
      label={title + (on ? ", seçili" : ", seçili değil")}
      kind={on ? "selected" : "plain"}
      onPress={onPress}
    />
  );
}
// Task selector for any screen that needs one task out of a list. A long list is
// narrowed by typing.
export function TaskPicker({
  label,
  empty,
  tasks,
  value,
  onChange,
}: {
  label: string;
  empty: string;
  tasks: Task[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const match = q.trim().toLocaleLowerCase("tr");
  const chosen = tasks.filter((t) => t.id === value);
  const found = tasks.filter(
    (t) => t.id !== value && t.title.toLocaleLowerCase("tr").includes(match),
  );
  return (
    <View style={{ gap: 8 }}>
      <Choice
        label={label}
        value={value}
        options={[
          ["", empty],
          ...[...chosen, ...found.slice(0, 8)].map(
            (t) => [t.id, t.title] as [string, string],
          ),
        ]}
        onChange={onChange}
      />
      {tasks.length > 8 ? (
        <Field label={label + " ara"} value={q} onChange={setQ} />
      ) : null}
    </View>
  );
}

// TaskForm on Android (FR-18–FR-25, FR-29, FR-31, FR-79).
export function TaskForm({ t }: { t: TasksState }) {
  const f = t.form!;
  const [context, setContext] = useState("");
  const field = (key: keyof Form) => (v: string) => t.edit({ [key]: v });
  const missions = (t.missions ?? []).map(
    (m) => [m.id, missionTitle(m).slice(0, 40)] as [string, string],
  );
  if (f.missionId && !missions.some(([id]) => id === f.missionId))
    missions.push([f.missionId, "Kayıtlı misyon"]);
  const goals = t.goals.map((g) => [g.id, g.title] as [string, string]);
  if (f.goalId && !goals.some(([id]) => id === f.goalId))
    goals.push([f.goalId, "Kayıtlı hedef"]);
  return (
    <Card title={f.updatedAt ? "Görevi düzenle" : "Yeni görev"}>
      <Field
        label="Başlık"
        maxLength={200}
        value={f.title}
        onChange={field("title")}
      />
      <Field
        label="Açıklama"
        multiline
        maxLength={10000}
        value={f.description}
        onChange={field("description")}
      />
      <Choice
        label="Misyon"
        value={f.missionId}
        options={missions}
        onChange={field("missionId")}
      />
      {goals.length ? (
        <Choice
          label="Hedef"
          value={f.goalId}
          options={[["", "Hedef yok"], ...goals]}
          onChange={field("goalId")}
        />
      ) : null}
      <TaskPicker
        label="Üst görev"
        empty="Üst görev yok"
        tasks={parentChoices(t.open, f.id)}
        value={f.parentTaskId}
        onChange={field("parentTaskId")}
      />
      <Choice
        label="Durum"
        value={f.status}
        options={statuses.map((s) => [s, statusLabels[s]])}
        onChange={(s) => t.edit({ status: s as TaskStatus })}
      />
      {f.status === "DEFERRED" ? (
        <Field
          label="Şu tarihe ertele (YYYY-AA-GG)"
          keyboardType="numbers-and-punctuation"
          value={f.deferredUntil}
          onChange={field("deferredUntil")}
        />
      ) : null}
      <View style={ui.row}>
        <Field
          label="Son tarih (YYYY-AA-GG)"
          keyboardType="numbers-and-punctuation"
          value={f.dueDay}
          onChange={field("dueDay")}
        />
        <Field
          label="Saat (SS:DD)"
          keyboardType="numbers-and-punctuation"
          value={f.dueTime}
          onChange={field("dueTime")}
        />
      </View>
      <Field
        label="Tahmini süre (dk)"
        keyboardType="number-pad"
        maxLength={5}
        value={f.effort}
        onChange={field("effort")}
      />
      <Field
        label="Yer"
        maxLength={300}
        value={f.location}
        onChange={field("location")}
      />
      <View style={ui.row}>
        <Toggle
          title="Önemli"
          on={f.importance}
          onPress={() => t.edit({ importance: !f.importance })}
        />
        <Toggle
          title="Acil"
          on={f.urgency}
          onPress={() => t.edit({ urgency: !f.urgency })}
        />
        <Toggle
          title="Sıradaki eylem"
          on={f.isNextAction}
          onPress={() => t.edit({ isNextAction: !f.isNextAction })}
        />
      </View>
      <Text style={ui.subtitle}>Bağlamlar</Text>
      <View style={ui.row}>
        {t.contexts.map((c) => (
          <Toggle
            key={c.id}
            title={c.name}
            on={f.contextIds.includes(c.id)}
            onPress={() => t.toggleContext(c.id)}
          />
        ))}
      </View>
      <Field
        label="Yeni bağlam"
        placeholder="@ev, @iş…"
        maxLength={60}
        value={context}
        onChange={setContext}
      />
      <Button
        title="Bağlam ekle"
        disabled={t.busy || !context.trim()}
        onPress={() => t.addContext(context, () => setContext(""))}
      />
      {t.error ? (
        <Text accessibilityRole="alert" style={ui.error}>
          {t.error}
        </Text>
      ) : null}
      <View style={ui.row}>
        <Button title="Vazgeç" onPress={t.close} />
        <Button
          title="Kaydet"
          kind="primary"
          disabled={t.busy || !f.title.trim()}
          onPress={t.save}
        />
      </View>
    </Card>
  );
}

// Subtasks, checklist, notes and time of a stored task (FR-21, FR-22, FR-32, FR-33).
export function TaskDetails({ t }: { t: TasksState }) {
  const f = t.form!;
  const d = t.details!;
  const [step, setStep] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(t.today);
  const [minutes, setMinutes] = useState("");
  const total = d.time.reduce((sum, e) => sum + e.durationMin, 0);
  return (
    <>
      <Card title="Alt görevler">
        {d.subtasks.length ? (
          d.subtasks.map((s) => (
            <Text key={s.id} style={ui.text}>
              {s.title} · {statusLabels[s.status]}
            </Text>
          ))
        ) : (
          <Text style={ui.muted}>Alt görev yok.</Text>
        )}
        <Button
          title="Alt görev ekle"
          disabled={t.busy}
          onPress={() => t.startNew({ id: f.id, missionId: f.missionId })}
        />
      </Card>

      <Card title="Kontrol listesi">
        {d.steps.map((s) => (
          <View key={s.id} style={ui.between}>
            <View style={{ flex: 1 }}>
              <Toggle
                title={s.text}
                on={s.done}
                onPress={() => t.toggleStep(s)}
              />
            </View>
            <Button
              title="Sil"
              label={s.text + " adımını sil"}
              disabled={t.busy}
              onPress={() => t.removeStep(s)}
            />
          </View>
        ))}
        <Field
          label="Yeni adım"
          maxLength={500}
          value={step}
          onChange={setStep}
        />
        <Button
          title="Adım ekle"
          disabled={t.busy || !step.trim()}
          onPress={() => t.addStep(step, () => setStep(""))}
        />
      </Card>

      <Card title="İlerleme notları">
        {d.notes.map((n) => (
          <View key={n.id} style={ui.entry}>
            <Text style={ui.text}>{n.text}</Text>
            <Text style={ui.muted}>{formatDue(n.createdAt, t.zone)}</Text>
          </View>
        ))}
        <Field
          label="Yeni not"
          multiline
          maxLength={20000}
          value={note}
          onChange={setNote}
        />
        <Button
          title="Not ekle"
          disabled={t.busy || !note.trim()}
          onPress={() => t.addNote(note, () => setNote(""))}
        />
      </Card>

      <Card title="Harcanan süre">
        <Text style={ui.muted}>
          Toplam {formatMinutes(total)}
          {f.effort ? " · Tahmin " + formatMinutes(Number(f.effort)) : ""}
        </Text>
        {d.time.map((e) => (
          <Text key={e.id} style={ui.text}>
            {formatDay(e.date, { dateStyle: "medium" })} ·{" "}
            {formatMinutes(e.durationMin)}
          </Text>
        ))}
        <Field
          label="Çalışma tarihi (YYYY-AA-GG)"
          keyboardType="numbers-and-punctuation"
          value={date}
          onChange={setDate}
        />
        <Field
          label="Süre (dakika)"
          keyboardType="number-pad"
          maxLength={4}
          value={minutes}
          onChange={setMinutes}
        />
        <Button
          title="Süre ekle"
          disabled={t.busy || !minutes}
          onPress={() => t.recordTime(date, minutes, () => setMinutes(""))}
        />
      </Card>
    </>
  );
}
