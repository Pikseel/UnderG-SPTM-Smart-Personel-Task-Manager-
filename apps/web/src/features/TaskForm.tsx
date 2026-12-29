import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  missionTitle,
  parentChoices,
  statuses,
  statusLabels,
  type TasksState,
} from "../../../../packages/client-core/tasks";
import {
  formatDay,
  formatDue,
  formatMinutes,
} from "../../../../packages/client-core/planning";
import type { Task, TaskStatus } from "../../../../packages/contracts";

// Task selector for any screen that needs one task out of a list.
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
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{empty}</option>
        {tasks.map((t) => (
          <option key={t.id} value={t.id}>
            {t.title}
          </option>
        ))}
      </select>
    </label>
  );
}

// TaskForm (FR-18–FR-25, FR-29, FR-31, FR-79).
export function TaskForm({ t }: { t: TasksState }) {
  const f = t.form!;
  const [context, setContext] = useState("");
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        void t.save();
      }}
    >
      <h3>{f.updatedAt ? "Görevi düzenle" : "Yeni görev"}</h3>
      <label>
        Başlık
        <input
          autoFocus
          required
          maxLength={200}
          value={f.title}
          onChange={(e) => t.edit({ title: e.target.value })}
        />
      </label>
      <label>
        Açıklama
        <textarea
          maxLength={10000}
          value={f.description}
          onChange={(e) => t.edit({ description: e.target.value })}
        />
      </label>
      <div className="fields">
        <label>
          Misyon
          <select
            required
            value={f.missionId}
            onChange={(e) => t.edit({ missionId: e.target.value })}
          >
            <option value="">Misyon seç…</option>
            {t.missions === null && f.missionId && (
              <option value={f.missionId}>Kayıtlı misyon</option>
            )}
            {t.missions?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.parentMissionId ? "– " : ""}
                {missionTitle(m)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Hedef
          <select
            value={f.goalId}
            disabled={!f.missionId}
            onChange={(e) => t.edit({ goalId: e.target.value })}
          >
            <option value="">Hedef yok</option>
            {f.goalId && !t.goals.some((g) => g.id === f.goalId) && (
              <option value={f.goalId}>Kayıtlı hedef</option>
            )}
            {t.goals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </select>
        </label>
        <TaskPicker
          label="Üst görev"
          empty="Üst görev yok"
          tasks={parentChoices(t.open, f.id)}
          value={f.parentTaskId}
          onChange={(parentTaskId) => t.edit({ parentTaskId })}
        />
        <label>
          Durum
          <select
            value={f.status}
            onChange={(e) => t.edit({ status: e.target.value as TaskStatus })}
          >
            {statuses.map((s) => (
              <option key={s} value={s}>
                {statusLabels[s]}
              </option>
            ))}
          </select>
        </label>
        {f.status === "DEFERRED" && (
          <label>
            Şu tarihe ertele
            <input
              type="date"
              required
              value={f.deferredUntil}
              onChange={(e) => t.edit({ deferredUntil: e.target.value })}
            />
          </label>
        )}
        <label>
          Son tarih
          <input
            type="date"
            value={f.dueDay}
            onChange={(e) => t.edit({ dueDay: e.target.value })}
          />
        </label>
        <label>
          Saat
          <input
            type="time"
            value={f.dueTime}
            onChange={(e) => t.edit({ dueTime: e.target.value })}
          />
        </label>
        <label>
          Tahmini süre (dk)
          <input
            type="number"
            min={0}
            max={99999}
            value={f.effort}
            onChange={(e) => t.edit({ effort: e.target.value })}
          />
        </label>
        <label>
          Yer
          <input
            maxLength={300}
            value={f.location}
            onChange={(e) => t.edit({ location: e.target.value })}
          />
        </label>
      </div>
      <div className="group">
        {(
          [
            ["importance", "Önemli"],
            ["urgency", "Acil"],
            ["isNextAction", "Sıradaki eylem"],
          ] as const
        ).map(([key, label]) => (
          <label className="check" key={key}>
            <input
              type="checkbox"
              checked={f[key]}
              onChange={(e) => t.edit({ [key]: e.target.checked })}
            />
            {label}
          </label>
        ))}
      </div>
      <fieldset>
        <legend>Bağlamlar</legend>
        <div className="group">
          {t.contexts.map((c) => (
            <label className="check" key={c.id}>
              <input
                type="checkbox"
                checked={f.contextIds.includes(c.id)}
                onChange={() => t.toggleContext(c.id)}
              />
              {c.name}
            </label>
          ))}
          <input
            aria-label="Yeni bağlam"
            placeholder="@ev, @iş…"
            maxLength={60}
            value={context}
            onChange={(e) => setContext(e.target.value)}
          />
          <button
            type="button"
            disabled={t.busy || !context.trim()}
            onClick={() => {
              void t.addContext(context, () => setContext(""));
            }}
          >
            Bağlam ekle
          </button>
        </div>
      </fieldset>
      {t.error && <p role="alert">{t.error}</p>}
      <div className="group">
        <button type="button" onClick={t.close}>
          Vazgeç
        </button>
        <button className="primary" disabled={t.busy || !f.title.trim()}>
          Kaydet
        </button>
      </div>
    </form>
  );
}

// Subtasks, checklist, notes and time of a stored task (FR-21, FR-22, FR-32, FR-33).
// Each part is saved at once, separately from the form above.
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
      <div className="card">
        <h3>Alt görevler</h3>
        {!d.subtasks.length && <p className="muted">Alt görev yok.</p>}
        <ul>
          {d.subtasks.map((s) => (
            <li key={s.id}>
              {s.title}
              <span className="meta">{statusLabels[s.status]}</span>
            </li>
          ))}
        </ul>
        <div className="group">
          <button
            disabled={t.busy}
            onClick={() => t.startNew({ id: f.id, missionId: f.missionId })}
          >
            <Plus size={16} /> Alt görev ekle
          </button>
        </div>
      </div>

      <div className="card">
        <h3>Kontrol listesi</h3>
        <ul>
          {d.steps.map((s) => (
            <li className="bar" key={s.id}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={s.done}
                  disabled={t.busy}
                  onChange={() => t.toggleStep(s)}
                />
                <span className={s.done ? "struck" : undefined}>{s.text}</span>
              </label>
              <button
                className="icon"
                aria-label={s.text + " adımını sil"}
                disabled={t.busy}
                onClick={() => t.removeStep(s)}
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
        <form
          className="group"
          onSubmit={(e) => {
            e.preventDefault();
            void t.addStep(step, () => setStep(""));
          }}
        >
          <input
            aria-label="Yeni adım"
            placeholder="Yeni adım…"
            maxLength={500}
            value={step}
            onChange={(e) => setStep(e.target.value)}
          />
          <button disabled={t.busy || !step.trim()}>Adım ekle</button>
        </form>
      </div>

      <div className="card">
        <h3>İlerleme notları</h3>
        <ul>
          {d.notes.map((n) => (
            <li className="note" key={n.id}>
              {n.text}
              <span className="meta">{formatDue(n.createdAt, t.zone)}</span>
            </li>
          ))}
        </ul>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void t.addNote(note, () => setNote(""));
          }}
        >
          <textarea
            aria-label="Yeni not"
            maxLength={20000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="group">
            <button disabled={t.busy || !note.trim()}>Not ekle</button>
          </div>
        </form>
      </div>

      <div className="card">
        <h3>Harcanan süre</h3>
        <p className="muted">
          Toplam {formatMinutes(total)}
          {f.effort && " · Tahmin " + formatMinutes(Number(f.effort))}
        </p>
        <ul>
          {d.time.map((e) => (
            <li key={e.id}>
              {formatDay(e.date, { dateStyle: "medium" })} ·{" "}
              {formatMinutes(e.durationMin)}
            </li>
          ))}
        </ul>
        <form
          className="group"
          onSubmit={(e) => {
            e.preventDefault();
            void t.recordTime(date, minutes, () => setMinutes(""));
          }}
        >
          <input
            type="date"
            aria-label="Çalışma tarihi"
            required
            max={t.today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <input
            type="number"
            aria-label="Süre (dakika)"
            placeholder="Dakika"
            required
            min={1}
            max={1440}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
          <button disabled={t.busy || !minutes}>Süre ekle</button>
        </form>
      </div>
    </>
  );
}
