import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import { useMissionText } from "../../../../packages/client-core/inbox";
import type { ScreenProps } from "../../../../packages/client-core";
import {
  classes,
  classLabels,
  formatDay,
  formatDue,
  formatTime,
  useDailyPlan,
} from "../../../../packages/client-core/planning";
import type { PriorityClass } from "../../../../packages/contracts";
import "./planning.css";

// DailyPlanView (FR-36–FR-46).
export function TodayScreen(props: ScreenProps) {
  const d = useDailyPlan(props);
  const mission = useMissionText(props);
  const [pick, setPick] = useState("");
  const zone = props.session.timeZone;
  const entries = d.plan?.entries ?? [];
  return (
    <div className="planner" aria-busy={d.busy}>
      {mission && (
        <aside style={{ overflowWrap: "anywhere" }}>
          <strong>Ana misyonum</strong>
          <p style={{ whiteSpace: "pre-wrap" }}>{mission}</p>
        </aside>
      )}
      <div className="card">
        <div className="bar">
          <button
            className="icon"
            aria-label="Önceki gün"
            onClick={() => d.shift(-1)}
          >
            <ChevronLeft size={18} />
          </button>
          <strong>{formatDay(d.date)}</strong>
          <div className="group">
            {d.date !== d.today && (
              <button onClick={() => d.setDate(d.today)}>Bugün</button>
            )}
            <button
              className="icon"
              aria-label="Sonraki gün"
              onClick={() => d.shift(1)}
            >
              <ChevronRight size={18} />
            </button>
            <button
              className="icon"
              aria-label="Yenile"
              disabled={d.busy}
              onClick={d.refresh}
            >
              <RefreshCw size={18} />
            </button>
          </div>
        </div>
        {!d.editable && (
          <p className="muted">
            Geçmiş bir günü görüntülüyorsun; liste ve öncelikler salt okunur.
          </p>
        )}
        {d.error && <p role="alert">{d.error}</p>}
        {d.status && <p role="status">{d.status}</p>}
        {d.warning && (
          <div className="notice" role="alert">
            <span>
              Bitmemiş A görevlerin var. Yine de bu görevi tamamlamak istiyor
              musun?
            </span>
            <div className="group">
              <button onClick={d.dismissWarning}>Vazgeç</button>
              <button
                className="primary"
                onClick={() => d.complete(d.warning!, true)}
              >
                Evet, tamamla
              </button>
            </div>
          </div>
        )}
      </div>

      {d.suggestions.length > 0 && (
        <div className="card">
          <h3>Öncelik önerileri</h3>
          <p className="muted">
            Öneriler, sen kabul edene kadar listeni değiştirmez.
          </p>
          <ul>
            {d.suggestions.map((s) => (
              <li className="entry" key={s.taskId}>
                <span className="badge A">A?</span>
                <span>
                  {d.taskTitle(s.taskId)}
                  <span className="meta">{s.reason}</span>
                </span>
                <span className="group">
                  <button onClick={() => d.rejectSuggestion(s)}>Reddet</button>
                  <button
                    className="primary"
                    disabled={d.busy}
                    onClick={() => d.acceptSuggestion(s)}
                  >
                    Kabul et
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card">
        <h3>Görev listesi</h3>
        {entries.length === 0 && !d.busy && (
          <p className="muted">Bu gün için listede görev yok.</p>
        )}
        {[...classes, null].map((cls) => {
          const group = entries.filter((e) => e.priorityClass === cls);
          if (!group.length) return null;
          return (
            <div key={cls ?? "none"}>
              <h4>{cls ? classLabels[cls] : "Sınıflandırılmamış"}</h4>
              <ul>
                {group.map((e, i) => {
                  const done = e.task.status === "COMPLETED";
                  return (
                    <li className={"entry" + (done ? " done" : "")} key={e.id}>
                      <span className={"badge " + (cls ?? "")}>
                        {cls ? cls + (e.rank ?? "") : "–"}
                      </span>
                      <span>
                        <span className="title">{e.task.title}</span>
                        <span className="meta">
                          {[
                            e.carriedOver && "Önceki günden devredildi",
                            e.task.archived && "Arşivlendi",
                            e.task.dueDateTime &&
                              "Son tarih " +
                                formatDue(e.task.dueDateTime, zone),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      {d.editable && !e.task.archived ? (
                        <span className="group">
                          <select
                            aria-label={e.task.title + " önceliği"}
                            value={e.priorityClass ?? ""}
                            disabled={d.busy}
                            onChange={(ev) => {
                              const next = ev.target.value as PriorityClass;
                              if (next)
                                void d.prioritize(
                                  e,
                                  next,
                                  d.nextRank(next, e.id),
                                );
                            }}
                          >
                            <option value="" disabled>
                              Sınıf
                            </option>
                            {classes.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                          {cls && (
                            <>
                              <button
                                className="icon"
                                aria-label="Yukarı taşı"
                                disabled={d.busy || i === 0}
                                onClick={() => d.move(e, -1)}
                              >
                                <ArrowUp size={16} />
                              </button>
                              <button
                                className="icon"
                                aria-label="Aşağı taşı"
                                disabled={d.busy || i === group.length - 1}
                                onClick={() => d.move(e, 1)}
                              >
                                <ArrowDown size={16} />
                              </button>
                            </>
                          )}
                          {!done && (
                            <button
                              className="icon"
                              aria-label="Tamamla"
                              disabled={d.busy}
                              onClick={() => d.complete(e)}
                            >
                              <Check size={16} />
                            </button>
                          )}
                        </span>
                      ) : (
                        <span />
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        {d.editable && (
          <form
            className="group"
            onSubmit={(ev) => {
              ev.preventDefault();
              if (pick) void d.addTask(pick).then(() => setPick(""));
            }}
          >
            {d.tasks === null ? (
              <p className="muted">
                Görev listesi hizmeti açıldığında buradan görev ekleyebilirsin.
              </p>
            ) : (
              <>
                <select
                  aria-label="Eklenecek görev"
                  value={pick}
                  onChange={(ev) => setPick(ev.target.value)}
                >
                  <option value="">Görev seç…</option>
                  {d.candidates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
                <button className="primary" disabled={!pick || d.busy}>
                  Listeye ekle
                </button>
              </>
            )}
          </form>
        )}
      </div>

      <div className="card">
        <h3>Randevular</h3>
        {d.plan?.appointments.length ? (
          <ul>
            {d.plan.appointments.map((a) => (
              <li className="entry" key={a.id}>
                <span className="badge">{formatTime(a.start, zone)}</span>
                <span>
                  {a.title}
                  <span className="meta">
                    {formatTime(a.start, zone)}–{formatTime(a.end, zone)}
                    {a.location && " · " + a.location}
                  </span>
                </span>
                <span />
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Bu gün için randevu yok.</p>
        )}
      </div>

      <form
        className="card"
        onSubmit={(ev) => {
          ev.preventDefault();
          void d.saveNote();
        }}
      >
        <label>
          Günün notu
          <textarea
            value={d.note}
            maxLength={20000}
            onChange={(ev) => d.setNote(ev.target.value)}
          />
        </label>
        <div className="group">
          <button
            className="primary"
            disabled={d.busy || d.note === (d.plan?.note?.text ?? "")}
          >
            Notu kaydet
          </button>
        </div>
      </form>
    </div>
  );
}
