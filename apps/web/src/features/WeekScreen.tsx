import { useState } from "react";
import { ChevronLeft, ChevronRight, Compass, Trash2 } from "lucide-react";
import type { ScreenProps } from "../../../../packages/client-core";
import {
  formatDay,
  formatMinutes,
  retroFields,
  totalMinutes,
  useWeek,
} from "../../../../packages/client-core/planning";
import "./planning.css";

const short = (d: string) =>
  formatDay(d, { weekday: "short", day: "numeric", month: "short" });

// WeeklyPlanView and WeeklyReviewView (FR-64–FR-71).
export function WeekScreen(props: ScreenProps) {
  const w = useWeek(props);
  const [task, setTask] = useState("");
  const [role, setRole] = useState("");
  const [suggestionRole, setSuggestionRole] = useState("");
  const s = w.summary;
  const habitDays = s ? s.habits.checks.filter((c) => c.done).length : 0;
  return (
    <div className="planner" aria-busy={w.busy}>
      <div className="card">
        <div className="bar">
          <button
            className="icon"
            aria-label="Önceki hafta"
            onClick={() => w.shift(-1)}
          >
            <ChevronLeft size={18} />
          </button>
          <strong>
            {short(w.week)} – {short(w.days[6])}
          </strong>
          <button
            className="icon"
            aria-label="Sonraki hafta"
            onClick={() => w.shift(1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
        {w.error && <p role="alert">{w.error}</p>}
        {w.status && <p role="status">{w.status}</p>}
      </div>

      <div className="card">
        <h3>Haftanın özeti</h3>
        <div className="stats">
          <div className="stat">
            <b>{s?.completed ?? "–"}</b>tamamlanan görev
          </div>
          <div className="stat">
            <b>{s?.remaining ?? "–"}</b>kalan görev
          </div>
          <div className="stat">
            <b>{s?.carriedOver ?? "–"}</b>devredilen giriş
          </div>
          <div className="stat">
            <b>{habitDays}</b>alışkanlık işareti
          </div>
          <div className="stat">
            <b>{s ? formatMinutes(totalMinutes(s)) : "–"}</b>kayıtlı süre
          </div>
        </div>
        {!!s?.timeByMission.length && (
          <>
            <h4>Misyonlara göre süre</h4>
            <ul>
              {s.timeByMission.map((m) => (
                <li className="bar time" key={m.missionId}>
                  <span>{m.title}</span>
                  <strong>{formatMinutes(m.minutes)}</strong>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="card">
        <div className="bar">
          <h3>Anahtar görevler</h3>
          <button
            className="primary"
            disabled={w.busy || !w.dirty}
            onClick={w.savePlan}
          >
            Planı kaydet
          </button>
        </div>
        {w.keyTasks.length === 0 && (
          <p className="muted">Bu hafta için anahtar görev yok.</p>
        )}
        <ul>
          {w.keyTasks.map((k) => (
            <li className="entry" key={k.taskId}>
              <span className="badge">{w.roleName(k.roleId).slice(0, 3)}</span>
              <span>
                {w.title(k.taskId)}
                <span className="meta">{w.roleName(k.roleId)}</span>
              </span>
              <span className="group">
                <select
                  aria-label={w.title(k.taskId) + " günü"}
                  value={k.plannedDate ?? ""}
                  onChange={(e) => w.planOn(k.taskId, e.target.value)}
                >
                  <option value="">Gün seçilmedi</option>
                  {w.days.map((d) => (
                    <option key={d} value={d} disabled={d < w.today}>
                      {short(d)}
                    </option>
                  ))}
                </select>
                <button
                  className="icon"
                  aria-label={w.title(k.taskId) + " çıkar"}
                  onClick={() => w.removeKeyTask(k.taskId)}
                >
                  <Trash2 size={14} />
                </button>
              </span>
            </li>
          ))}
        </ul>
        {w.roles && w.tasks ? (
          <form
            className="group"
            onSubmit={(e) => {
              e.preventDefault();
              w.addKeyTask(task, role);
              setTask("");
            }}
          >
            <select
              aria-label="Rol"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="">Rol seç…</option>
              {w.roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Görev"
              value={task}
              onChange={(e) => setTask(e.target.value)}
            >
              <option value="">Görev seç…</option>
              {w.candidates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
            <button disabled={!task || !role}>Ekle</button>
          </form>
        ) : (
          <p className="muted">
            Roller ve görevler hizmeti açıldığında buradan anahtar görev
            ekleyebilirsin.
          </p>
        )}
        <p className="muted">
          Gün seçilen anahtar görevler, kaydettiğinde o günün listesine bir kez
          eklenir.
        </p>
      </div>

      {w.suggestions.length > 0 && (
        <div className="card">
          <h3>Haftalık plan önerileri</h3>
          <p className="muted">
            Öneriler, sen kabul edene kadar planı değiştirmez.
          </p>
          <select
            aria-label="Öneri rolü"
            value={suggestionRole}
            onChange={(e) => setSuggestionRole(e.target.value)}
          >
            <option value="">Kabul için rol seç…</option>
            {(w.roles ?? []).map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <ul>
            {w.suggestions.map((x) => (
              <li className="entry" key={x.taskId}>
                <span className="badge">?</span>
                <span>
                  {w.title(x.taskId)}
                  <span className="meta">{x.reason}</span>
                </span>
                <span className="group">
                  <button onClick={() => w.rejectSuggestion(x)}>Reddet</button>
                  <button
                    className="primary"
                    disabled={!suggestionRole}
                    onClick={() => w.acceptSuggestion(x, suggestionRole)}
                  >
                    Kabul et
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          void w.saveReview();
        }}
      >
        <div className="bar">
          <h3>Haftalık değerlendirme</h3>
          <button type="button" onClick={w.openMission}>
            <Compass size={16} /> Misyonumu yeniden gözden geçir
          </button>
        </div>
        {retroFields.map(([key, label]) => (
          <label key={key}>
            {label}
            <textarea
              maxLength={20000}
              value={w.form[key]}
              onChange={(e) => w.setAnswer(key, e.target.value)}
            />
          </label>
        ))}
        <div className="group">
          <button className="primary" disabled={w.busy}>
            Değerlendirmeyi kaydet
          </button>
          {w.review && (
            <span className="muted">
              Son kayıt: {new Date(w.review.updatedAt).toLocaleString("tr-TR")}
            </span>
          )}
        </div>
      </form>
    </div>
  );
}
