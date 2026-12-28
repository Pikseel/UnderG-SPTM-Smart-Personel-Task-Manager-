import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ScreenProps } from "../../../../packages/client-core";
import {
  duration,
  periodLabels,
  useReport,
  type Period,
} from "../../../../packages/client-core/reports";
import "./planning.css";
import "./calendar.css";

// ReportsView (FR-74).
export function ReportsScreen(props: ScreenProps) {
  const r = useReport(props);
  const m = r.report?.metrics;
  const total = m?.trackedMinutes ?? 0;
  return (
    <div className="planner reports" aria-busy={r.busy}>
      <div className="card">
        <div className="bar">
          <div className="group">
            <button
              className="icon"
              aria-label="Önceki dönem"
              onClick={() => r.shift(-1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              className="icon"
              aria-label="Sonraki dönem"
              disabled={!r.canGoForward}
              onClick={() => r.shift(1)}
            >
              <ChevronRight size={18} />
            </button>
            <strong>{r.heading}</strong>
          </div>
          <div className="switch" role="group" aria-label="Dönem">
            {(Object.keys(periodLabels) as Period[]).map((p) => (
              <button
                key={p}
                aria-pressed={p === r.period}
                onClick={() => r.setPeriod(p)}
              >
                {periodLabels[p]}
              </button>
            ))}
          </div>
        </div>
        {r.error && <p role="alert">{r.error}</p>}
        <div className="stats">
          <div className="stat">
            <b>{m?.completed ?? "–"}</b>tamamlanan görev
          </div>
          <div className="stat">
            <b>{m?.planned ?? "–"}</b>günlük listelere giren görev
          </div>
          <div className="stat">
            <b>{m ? duration(total) : "–"}</b>kayıtlı süre
          </div>
        </div>
      </div>
      {r.report && (
        <>
          <div className="card">
            <h3>Tamamlanan görevler</h3>
            {m?.completed ? (
              <ol
                className="bars"
                aria-label={
                  r.period === "quarter" ? "Haftalara göre" : "Günlere göre"
                }
              >
                {r.bars.map((b, i) => (
                  <li key={b.key} title={b.label + ": " + b.count}>
                    <span className="count">{b.count || ""}</span>
                    <i style={{ height: (b.count / r.peak) * 120 }} />
                    <span
                      className={
                        "tick" + (r.bars.length > 14 && i % 5 ? " quiet" : "")
                      }
                    >
                      {b.label}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">Bu dönemde tamamlanan görev yok.</p>
            )}
          </div>
          <div className="card">
            <h3>Misyonlara göre süre</h3>
            {!r.report.timeByMission.length && (
              <p className="muted">Bu dönemde kayıtlı süre yok.</p>
            )}
            {r.report.timeByMission.map((t) => (
              <label className="meter" key={t.missionId}>
                <span>{t.title}</span>
                <span>{duration(t.minutes)}</span>
                <progress max={total} value={t.minutes} />
              </label>
            ))}
          </div>
          <div className="card">
            <h3>Hedef ilerlemesi</h3>
            <p className="muted">Hedefe bağlı görevlerin bugünkü durumu.</p>
            {!r.report.goals.length && <p className="muted">Hedef yok.</p>}
            {r.report.goals.map((g) => (
              <label className="meter" key={g.goalId}>
                <span>{g.title}</span>
                <span>%{g.progress}</span>
                <progress max={100} value={g.progress} />
              </label>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
