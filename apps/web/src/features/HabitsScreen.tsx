import {
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import type { ScreenProps } from "../../../../packages/client-core";
import { useHabits } from "../../../../packages/client-core/planning";
import "./planning.css";

const monthName = (month: string) =>
  new Intl.DateTimeFormat("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(month + "-01T00:00:00Z"));

// HabitTrackerView (FR-59–FR-63).
export function HabitsScreen(props: ScreenProps) {
  const h = useHabits(props);
  const e = h.editing;
  return (
    <div className="planner" aria-busy={h.busy}>
      <div className="card">
        <div className="bar">
          <button
            className="icon"
            aria-label="Önceki ay"
            onClick={() => h.shiftMonth(-1)}
          >
            <ChevronLeft size={18} />
          </button>
          <strong>{monthName(h.month)}</strong>
          <div className="group">
            <button
              className="icon"
              aria-label="Sonraki ay"
              onClick={() => h.shiftMonth(1)}
            >
              <ChevronRight size={18} />
            </button>
            <button className="primary" onClick={h.startNew}>
              <Plus size={16} /> Yeni alışkanlık
            </button>
          </div>
        </div>
        {h.error && <p role="alert">{h.error}</p>}
        {h.status && <p role="status">{h.status}</p>}
      </div>

      {e && (
        <form
          className="card"
          onSubmit={(ev) => {
            ev.preventDefault();
            void h.save();
          }}
        >
          <h3>
            {e.data.updatedAt ? "Alışkanlığı düzenle" : "Yeni alışkanlık"}
          </h3>
          <div className="fields">
            <label>
              Ad
              <input
                required
                maxLength={120}
                value={e.data.name}
                onChange={(ev) => h.change({ name: ev.target.value })}
              />
            </label>
            <label>
              Tür
              <select
                value={e.data.type}
                onChange={(ev) =>
                  h.change({ type: ev.target.value as "BUILD" | "QUIT" })
                }
              >
                <option value="BUILD">Kazanılacak</option>
                <option value="QUIT">Bırakılacak</option>
              </select>
            </label>
            <label>
              Haftada hedef gün
              <select
                value={e.data.targetDaysPerWeek}
                onChange={(ev) =>
                  h.change({ targetDaysPerWeek: Number(ev.target.value) })
                }
              >
                {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                  <option key={n} value={n}>
                    {n === 7 ? "Her gün" : n + " gün"}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Başlangıç
              <input
                type="date"
                required
                value={e.data.startDate}
                onChange={(ev) => h.change({ startDate: ev.target.value })}
              />
            </label>
            <label>
              Hatırlatma saati
              <input
                type="time"
                value={e.data.reminderTime ?? ""}
                onChange={(ev) =>
                  h.change({ reminderTime: ev.target.value || null })
                }
              />
            </label>
          </div>
          <div className="group">
            <button type="button" onClick={h.cancel}>
              Vazgeç
            </button>
            <button
              className="primary"
              disabled={h.busy || !e.data.name.trim()}
            >
              Kaydet
            </button>
          </div>
        </form>
      )}

      {h.deleting && (
        <div className="card notice" role="alert">
          <span>
            “{h.deleting.name}” ve tüm işaretleri kalıcı olarak silinecek. Bu
            işlem geri alınamaz.
          </span>
          <div className="group">
            <button onClick={() => h.setDeleting(null)}>Vazgeç</button>
            <button
              className="danger"
              disabled={h.busy}
              onClick={() => h.remove(h.deleting!)}
            >
              Evet, sil
            </button>
          </div>
        </div>
      )}

      <div className="card">
        <h3>Aylık tablo</h3>
        {h.grid.habits.length === 0 ? (
          <p className="muted">Bu ay izlenen alışkanlık yok.</p>
        ) : (
          <div className="grid-wrap">
            <table>
              <thead>
                <tr>
                  <th>Alışkanlık</th>
                  {h.days.map((d) => (
                    <th
                      key={d}
                      className={d === h.today ? "today-col" : undefined}
                    >
                      {Number(d.slice(8))}
                    </th>
                  ))}
                  <th>Oran</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {h.grid.habits.map((habit) => {
                  const rate = h.rate(habit);
                  return (
                    <tr key={habit.id}>
                      <th>
                        {habit.name}
                        <span className="meta">
                          {habit.type === "QUIT"
                            ? "Bırakılacak"
                            : "Kazanılacak"}{" "}
                          ·{" "}
                          {habit.targetDaysPerWeek === 7
                            ? "her gün"
                            : "haftada " + habit.targetDaysPerWeek}
                          {habit.reminderTime && " · " + habit.reminderTime}
                        </span>
                      </th>
                      {h.days.map((d) => {
                        const c = h.check(habit.id, d);
                        const allowed = d >= habit.startDate && d <= h.today;
                        return (
                          <td key={d}>
                            {allowed && (
                              <button
                                aria-pressed={!!c?.done}
                                aria-label={habit.name + " " + d}
                                disabled={h.busy}
                                onClick={() => h.toggle(habit.id, d)}
                              >
                                {c?.done && <Check size={14} />}
                              </button>
                            )}
                          </td>
                        );
                      })}
                      <td>{rate === null ? "–" : "%" + rate}</td>
                      <td>
                        <span className="group">
                          <button
                            className="icon"
                            aria-label={habit.name + " düzenle"}
                            onClick={() => h.edit(habit)}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            className="icon"
                            aria-label={habit.name + " sil"}
                            onClick={() => h.setDeleting(habit)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted">
          İşaret, o gün hedefe uyduğunu gösterir: kazanılacak alışkanlıkta
          yaptığını, bırakılacak alışkanlıkta uzak durduğunu.
        </p>
      </div>
    </div>
  );
}
