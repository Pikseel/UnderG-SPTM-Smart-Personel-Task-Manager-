import {
  Archive,
  Check,
  ListTree,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { ScreenProps } from "../../../../packages/client-core";
import {
  arrange,
  confirmText,
  dueLabels,
  missionTitle,
  quadrantLabels,
  quadrantOf,
  quadrants,
  statuses,
  statusLabels,
  taskViewLabels,
  useTasks,
  type DueFilter,
  type TaskFilters,
  type TasksState,
  type TaskView,
} from "../../../../packages/client-core/tasks";
import {
  formatDay,
  formatDue,
} from "../../../../packages/client-core/planning";
import type { Task } from "../../../../packages/contracts";
import { TaskDetails, TaskForm } from "./TaskForm";
import "./planning.css";
import "./tasks.css";

function TaskRow({
  t,
  task,
  depth = 0,
}: {
  t: TasksState;
  task: Task;
  depth?: number;
}) {
  const done = task.status === "COMPLETED";
  const late =
    !done && !!task.dueDateTime && Date.parse(task.dueDateTime) < Date.now();
  const parent =
    !depth && t.open.find((x) => x.id === task.parentTaskId)?.title;
  const meta = [
    statusLabels[task.status] +
      (task.deferredUntil
        ? ": " + formatDay(task.deferredUntil, { dateStyle: "medium" })
        : ""),
    task.completedOn && formatDay(task.completedOn, { dateStyle: "medium" }),
    task.dueDateTime &&
      (late ? "Tarihi geçti: " : "Son tarih ") +
        formatDue(task.dueDateTime, t.zone),
    task.isNextAction && "Sıradaki eylem",
    parent && "Üst görev: " + parent,
    t.missionName(task.missionId),
    ...task.contextIds.map(t.contextName),
  ];
  return (
    <li
      className={"entry" + (done ? " done" : "")}
      style={{ marginLeft: Math.min(depth, 4) * 22 }}
    >
      <span
        className="badge"
        title={quadrantLabels[quadrantOf(task)]}
        aria-label={quadrantLabels[quadrantOf(task)]}
      >
        Q{quadrantOf(task)}
      </span>
      <span>
        <span className="title">{task.title}</span>
        <span className="meta">{meta.filter(Boolean).join(" · ")}</span>
      </span>
      <span className="group">
        {!task.archived && (
          <>
            {!done && (
              <button
                className="icon"
                aria-label={task.title + " görevini tamamla"}
                title="Tamamla"
                disabled={t.busy}
                onClick={() => t.complete(task)}
              >
                <Check size={16} />
              </button>
            )}
            <button
              className="icon"
              aria-label={task.title + " görevini düzenle"}
              title="Düzenle"
              disabled={t.busy}
              onClick={() => t.select(task)}
            >
              <Pencil size={16} />
            </button>
            <button
              className="icon"
              aria-label={task.title + " görevine alt görev ekle"}
              title="Alt görev ekle"
              disabled={t.busy}
              onClick={() => t.startNew(task)}
            >
              <ListTree size={16} />
            </button>
            <button
              className="icon"
              aria-label={task.title + " görevini arşivle"}
              title="Arşivle"
              disabled={t.busy}
              onClick={() => t.ask("archive", task)}
            >
              <Archive size={16} />
            </button>
          </>
        )}
        <button
          className="icon"
          aria-label={task.title + " görevini sil"}
          title="Sil"
          disabled={t.busy}
          onClick={() => t.ask("delete", task)}
        >
          <Trash2 size={16} />
        </button>
      </span>
    </li>
  );
}

// TaskListView and QuadrantView (FR-25–FR-30, FR-34, FR-35, FR-78, FR-79).
export function TasksScreen(props: ScreenProps) {
  const t = useTasks(props);
  const f = t.filters;
  return (
    <div className="planner tasks" aria-busy={t.busy}>
      <div className="card">
        <div className="bar">
          <div className="switch" role="group" aria-label="Görünüm">
            {(Object.keys(taskViewLabels) as TaskView[]).map((v) => (
              <button
                key={v}
                aria-pressed={v === t.view}
                onClick={() => t.setView(v)}
              >
                {taskViewLabels[v]}
              </button>
            ))}
          </div>
          <div className="group">
            <button
              className="icon"
              aria-label="Yenile"
              title="Yenile"
              disabled={t.busy}
              onClick={t.refresh}
            >
              <RefreshCw size={18} />
            </button>
            <button
              className="primary"
              disabled={!t.missions?.length}
              onClick={() => t.startNew()}
            >
              <Plus size={16} /> Yeni görev
            </button>
          </div>
        </div>
        {t.missions !== undefined && !t.missions?.length && (
          <div className="notice">
            <span>
              Her görev bir misyona bağlıdır.{" "}
              {t.missions === null
                ? "Misyon bölümü açıldığında görev ekleyebilirsin."
                : "Görev eklemek için önce misyonunu yaz."}
            </span>
            {t.missions && (
              <div className="group">
                <button onClick={() => props.navigate("mission")}>
                  Misyona git
                </button>
              </div>
            )}
          </div>
        )}
        <div className="fields">
          <label>
            Misyon
            <select
              value={f.missionId}
              onChange={(e) => t.setFilter({ missionId: e.target.value })}
            >
              <option value="">Tüm misyonlar</option>
              {t.missions?.map((m) => (
                <option key={m.id} value={m.id}>
                  {missionTitle(m)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Bağlam
            <select
              value={f.contextId}
              onChange={(e) => t.setFilter({ contextId: e.target.value })}
            >
              <option value="">Tüm bağlamlar</option>
              {t.contexts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Son tarih
            <select
              value={f.due}
              onChange={(e) =>
                t.setFilter({ due: e.target.value as DueFilter })
              }
            >
              {(Object.keys(dueLabels) as DueFilter[]).map((d) => (
                <option key={d} value={d}>
                  {dueLabels[d]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Durum
            <select
              value={f.status}
              onChange={(e) =>
                t.setFilter({ status: e.target.value as TaskFilters["status"] })
              }
            >
              <option value="">Açık görevler</option>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {statusLabels[s]}
                </option>
              ))}
              <option value="ARCHIVED">Arşiv</option>
            </select>
          </label>
          <label>
            Ara
            <input
              type="search"
              maxLength={200}
              value={f.q}
              onChange={(e) => t.setFilter({ q: e.target.value })}
            />
          </label>
        </div>
        <div className="group">
          <label className="check">
            <input
              type="checkbox"
              checked={f.next}
              onChange={(e) => t.setFilter({ next: e.target.checked })}
            />
            Yalnızca sıradaki eylemler
          </label>
          {t.filtered && (
            <button onClick={t.clearFilters}>Filtreleri temizle</button>
          )}
        </div>
        {t.error && !t.form && <p role="alert">{t.error}</p>}
        {t.status && <p role="status">{t.status}</p>}
      </div>

      {t.confirming && (
        <div className="card notice" role="alert">
          <span>{confirmText(t.confirming)}</span>
          <div className="group">
            {/* Focus also scrolls to the question from a long list. */}
            <button autoFocus onClick={t.dismiss}>
              Vazgeç
            </button>
            <button className="danger" disabled={t.busy} onClick={t.confirm}>
              {t.confirming.action === "archive"
                ? "Evet, arşivle"
                : "Evet, sil"}
            </button>
          </div>
        </div>
      )}

      {t.form && <TaskForm key={t.form.id} t={t} />}
      {t.form && t.details && <TaskDetails key={"d" + t.form.id} t={t} />}

      {t.view === "list" ? (
        <div className="card">
          <h3>Görevler ({t.tasks.length})</h3>
          {!t.tasks.length && !t.busy && (
            <p className="muted">
              {t.filtered ? "Bu filtreye uyan görev yok." : "Açık görev yok."}
            </p>
          )}
          <ul>
            {arrange(t.tasks).map(({ task, depth }) => (
              <TaskRow key={task.id} t={t} task={task} depth={depth} />
            ))}
          </ul>
        </div>
      ) : (
        <div className="matrix">
          {quadrants.map((q) => {
            const group = t.tasks.filter((x) => quadrantOf(x) === q);
            return (
              <section className="card" key={q} aria-label={quadrantLabels[q]}>
                <h4>{quadrantLabels[q]}</h4>
                {!group.length && <p className="muted">Görev yok.</p>}
                <ul>
                  {group.map((task) => (
                    <TaskRow key={task.id} t={t} task={task} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
