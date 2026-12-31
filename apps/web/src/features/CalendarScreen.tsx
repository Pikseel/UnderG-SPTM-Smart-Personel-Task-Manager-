import { useRef, useState } from "react";
import { GoogleOAuthProvider, useGoogleLogin } from "@react-oauth/google";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  Repeat,
} from "lucide-react";
import type { ScreenProps } from "../../../../packages/client-core";
import type { Appointment, Frequency } from "../../../../packages/contracts";
import {
  dayNames,
  mainMissionText,
  outcomeLabels,
  syncLabels,
  timeLabel,
  useCalendar,
  useNotifications,
  viewLabels,
  type CalendarState,
  type CalendarView,
} from "../../../../packages/client-core/calendar";
import { formatDay } from "../../../../packages/client-core/planning";
import { webPush } from "./push";
import "./planning.css";
import "./calendar.css";

declare const __GOOGLE_CLIENT_ID__: string;
const calendarScope = "https://www.googleapis.com/auth/calendar.events";

// CalendarView (FR-47–FR-58, FR-83).
export function CalendarScreen(props: ScreenProps) {
  const c = useCalendar(props);
  return (
    <div className="planner calendar" aria-busy={c.busy}>
      <div className="card">
        <div className="bar">
          <div className="group">
            <button
              className="icon"
              aria-label="Önceki"
              onClick={() => c.shift(-1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              className="icon"
              aria-label="Sonraki"
              onClick={() => c.shift(1)}
            >
              <ChevronRight size={18} />
            </button>
            <strong>{c.heading}</strong>
          </div>
          <div className="group">
            <button onClick={() => c.setDate(c.today)}>Bugün</button>
            <div className="switch" role="group" aria-label="Görünüm">
              {(Object.keys(viewLabels) as CalendarView[]).map((v) => (
                <button
                  key={v}
                  aria-pressed={v === c.view}
                  onClick={() => c.setView(v)}
                >
                  {viewLabels[v]}
                </button>
              ))}
            </div>
            <button
              className="icon"
              aria-label="Yenile"
              title="Yenile"
              disabled={c.busy}
              onClick={c.refresh}
            >
              <RefreshCw size={18} />
            </button>
            <button className="primary" onClick={() => c.startNew()}>
              <Plus size={16} /> Yeni randevu
            </button>
          </div>
        </div>
        {c.error && <p role="alert">{c.error}</p>}
        {c.status && <p role="status">{c.status}</p>}
      </div>
      {c.notices.map((n) => (
        <div className="notice" key={n.id}>
          <span>
            <b>{n.title}</b>: {outcomeLabels[n.outcome]}
            {n.replaced && (
              <span className="meta">
                Değiştirilen sürüm: {n.replaced.title},{" "}
                {new Date(n.replaced.start).toLocaleString("tr-TR", {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: c.zone,
                })}
                {n.replaced.location && ", " + n.replaced.location}
              </span>
            )}
          </span>
          <div className="group">
            {n.outcome === "UNRESOLVED" ? (
              <>
                <button disabled={c.busy} onClick={() => c.resolve(n, "LOCAL")}>
                  Randevuyu koru
                </button>
                <button
                  className="danger"
                  disabled={c.busy}
                  onClick={() => c.resolve(n, "REMOTE")}
                >
                  Buradan da sil
                </button>
              </>
            ) : (
              <button disabled={c.busy} onClick={() => c.dismiss(n)}>
                Tamam
              </button>
            )}
          </div>
        </div>
      ))}
      {c.form && <AppointmentCard key={c.form.id} c={c} />}
      <div className="card">
        {c.view === "month" ? <Month c={c} /> : <Days c={c} />}
      </div>
      <Accounts c={c} />
      <Notifications
        {...props}
        configured={c.integrations?.notifications ?? false}
      />
    </div>
  );
}

function Chip({
  c,
  a,
  day,
}: {
  c: CalendarState;
  a: Appointment;
  day: string;
}) {
  const sync = syncLabels[a.syncState];
  return (
    <button
      className="chip"
      aria-current={c.selected?.id === a.id || undefined}
      onClick={() => c.open(a)}
    >
      <span className="meta">
        {timeLabel(a, day, c.zone)}
        {a.recurrence && <Repeat aria-label="Tekrarlı" />}
      </span>
      <span className="name">{a.title}</span>
      {c.view !== "month" && (
        <>
          {a.location && <span className="meta">{a.location}</span>}
          {a.calendarName && (
            <span className="meta source" title={a.calendarName}>
              {a.calendarName}
            </span>
          )}
        </>
      )}
      {sync && (
        <span className="meta sync" data-sync={a.syncState}>
          {sync}
        </span>
      )}
    </button>
  );
}
function Days({ c }: { c: CalendarState }) {
  return (
    <div className={c.view === "week" ? "week-grid" : "day-list"}>
      {c.days.map((d) => {
        const list = c.on(d);
        return (
          <section
            key={d}
            className={"cell" + (d === c.today ? " now" : "")}
            aria-label={formatDay(d)}
          >
            {c.view === "week" && (
              <button
                className="date"
                onClick={() => {
                  c.setDate(d);
                  c.setView("day");
                }}
              >
                {formatDay(d, { weekday: "short", day: "numeric" })}
              </button>
            )}
            {list.map((a) => (
              <Chip key={a.id + a.start} c={c} a={a} day={d} />
            ))}
            {!list.length && (
              <span className="muted">
                {c.view === "day" ? "Bu gün için randevu yok." : "–"}
              </span>
            )}
          </section>
        );
      })}
    </div>
  );
}
function Month({ c }: { c: CalendarState }) {
  return (
    <div className="month-grid">
      {dayNames.map((n) => (
        <span className="head" key={n}>
          {n}
        </span>
      ))}
      {c.days.map((d) => {
        const list = c.on(d);
        const other = d.slice(0, 7) !== c.date.slice(0, 7);
        return (
          <section
            key={d}
            className={
              "cell" + (d === c.today ? " now" : "") + (other ? " other" : "")
            }
            aria-label={formatDay(d)}
          >
            <button
              className="date"
              aria-label={formatDay(d) + ", " + list.length + " randevu"}
              onClick={() => {
                c.setDate(d);
                c.setView("day");
              }}
            >
              {Number(d.slice(8))}
              {list.length > 0 && <i aria-hidden>{list.length}</i>}
            </button>
            {list.slice(0, 3).map((a) => (
              <Chip key={a.id + a.start} c={c} a={a} day={d} />
            ))}
            {list.length > 3 && (
              <span className="muted">+{list.length - 3}</span>
            )}
          </section>
        );
      })}
    </div>
  );
}

function AppointmentCard({ c }: { c: CalendarState }) {
  const f = c.form!;
  const a = c.selected;
  const [mission, setMission] = useState("");
  const mainMission = mainMissionText(c.missions);
  const target = mission || f.missionId || c.missions?.[0]?.id || "";
  const usable = c.accounts.filter((x) => x.provider === "GOOGLE");
  return (
    <div className="card">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void c.save();
        }}
      >
        <h3>{a ? "Randevuyu düzenle" : "Yeni randevu"}</h3>
        {a?.recurrence && (
          <p className="muted">
            Tekrarlı randevu: değişiklik ve silme bütün seriye uygulanır.
          </p>
        )}
        <div className="fields">
          <label>
            Başlık
            <input
              required
              autoFocus
              maxLength={200}
              value={f.title}
              onChange={(e) => c.edit({ title: e.target.value })}
            />
          </label>
          <label>
            Yer
            <input
              maxLength={300}
              value={f.location}
              onChange={(e) => c.edit({ location: e.target.value })}
            />
          </label>
        </div>
        <label className="inline">
          <input
            type="checkbox"
            checked={f.allDay}
            onChange={(e) => c.edit({ allDay: e.target.checked })}
          />
          Tüm gün
        </label>
        <div className="fields">
          <label>
            Başlangıç
            <span className="group">
              <input
                type="date"
                required
                value={f.startDay}
                onChange={(e) => c.edit({ startDay: e.target.value })}
              />
              {!f.allDay && (
                <input
                  type="time"
                  required
                  aria-label="Başlangıç saati"
                  value={f.startTime}
                  onChange={(e) => c.edit({ startTime: e.target.value })}
                />
              )}
            </span>
          </label>
          <label>
            Bitiş
            <span className="group">
              <input
                type="date"
                required
                min={f.startDay}
                value={f.endDay}
                onChange={(e) => c.edit({ endDay: e.target.value })}
              />
              {!f.allDay && (
                <input
                  type="time"
                  required
                  aria-label="Bitiş saati"
                  value={f.endTime}
                  onChange={(e) => c.edit({ endTime: e.target.value })}
                />
              )}
            </span>
          </label>
          <label>
            Tekrar
            <select
              value={f.frequency}
              onChange={(e) =>
                c.edit({ frequency: e.target.value as Frequency | "" })
              }
            >
              <option value="">Tekrarlanmaz</option>
              <option value="DAILY">Her gün</option>
              <option value="WEEKLY">Her hafta</option>
            </select>
          </label>
          {f.frequency && (
            <label>
              Tekrarın son günü (isteğe bağlı)
              <input
                type="date"
                min={f.startDay}
                value={f.endDate}
                onChange={(e) => c.edit({ endDate: e.target.value })}
              />
            </label>
          )}
          {!!c.missions?.length && (
            <label>
              Misyon
              <select
                value={f.missionId}
                onChange={(e) => c.edit({ missionId: e.target.value })}
              >
                <option value="">Seçilmedi</option>
                {c.missions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.text.slice(0, 60)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {usable.length > 0 && (
            <label>
              Takvim
              <select
                disabled={!!a?.calendarAccountId}
                value={f.calendarAccountId}
                onChange={(e) => c.edit({ calendarAccountId: e.target.value })}
              >
                <option value="">Yalnızca SPTM</option>
                {usable.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.accountName}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {f.frequency === "WEEKLY" && (
          <div className="group" role="group" aria-label="Tekrar günleri">
            {dayNames.map((n, i) => (
              <button
                key={n}
                type="button"
                className="day"
                aria-pressed={f.daysOfWeek.includes(i + 1)}
                onClick={() => c.toggleDay(i + 1)}
              >
                {n}
              </button>
            ))}
          </div>
        )}
        {a && syncLabels[a.syncState] && (
          <p className="muted sync" data-sync={a.syncState} role="status">
            {syncLabels[a.syncState]}
          </p>
        )}
        <div className="group">
          <button className="primary" disabled={c.busy}>
            Kaydet
          </button>
          <button type="button" onClick={c.close}>
            Kapat
          </button>
          {a && !c.deleting && (
            <button
              type="button"
              className="danger"
              onClick={() => c.setDeleting(true)}
            >
              Sil
            </button>
          )}
        </div>
      </form>
      {a && c.deleting && (
        <div className="notice" role="alertdialog" aria-label="Silme onayı">
          <span>
            <b>{a.title}</b> silinsin mi?
            {a.recurrence && " Serideki bütün randevular silinir."}
            {a.calendarName && " Bağlı takvimden de silinir."}
          </span>
          <div className="group">
            <button className="danger" disabled={c.busy} onClick={c.remove}>
              Evet, sil
            </button>
            <button onClick={() => c.setDeleting(false)}>Vazgeç</button>
          </div>
        </div>
      )}
      {a && (
        <>
          <h4>Notlar</h4>
          {a.notes.length > 0 && (
            <ul>
              {a.notes.map((n) => (
                <li className="note" key={n.id}>
                  {n.text}
                  <span className="meta">
                    {new Date(n.createdAt).toLocaleString("tr-TR", {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: c.zone,
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void c.addNote();
            }}
          >
            <textarea
              aria-label="Yeni not"
              placeholder="Görüşme notu…"
              maxLength={20000}
              value={c.note}
              onChange={(e) => c.setNote(e.target.value)}
            />
            <div className="group">
              <button disabled={c.busy || !c.note.trim()}>Not ekle</button>
            </div>
          </form>
          {c.integrations?.tasks && !!c.missions?.length && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void c.addFollowUp(target);
              }}
            >
              <h4>Takip görevi</h4>
              {mainMission && (
                <aside>
                  <strong>Ana misyonum</strong>
                  <p
                    style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                  >
                    {mainMission}
                  </p>
                </aside>
              )}
              <div className="group">
                <input
                  aria-label="Takip görevi başlığı"
                  maxLength={200}
                  value={c.followUp}
                  onChange={(e) => c.setFollowUp(e.target.value)}
                />
                <select
                  aria-label="Takip görevinin misyonu"
                  value={target}
                  onChange={(e) => setMission(e.target.value)}
                >
                  {c.missions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.text.slice(0, 60)}
                    </option>
                  ))}
                </select>
                <button disabled={c.busy || !c.followUp.trim()}>Oluştur</button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}

function ConnectButton({ c, ready }: { c: CalendarState; ready: boolean }) {
  // The popup answers through callbacks; the hook waits for one promise.
  const settle = useRef<(code: string | null) => void>(undefined);
  const cancel = () => settle.current?.(null);
  const login = useGoogleLogin({
    flow: "auth-code",
    scope: calendarScope,
    onSuccess: (r) => settle.current?.(r.code),
    onError: cancel,
    onNonOAuthError: cancel,
  });
  return (
    <button
      disabled={c.busy || !ready}
      onClick={() =>
        c.connect(
          "web",
          () =>
            new Promise<string | null>((resolve) => {
              settle.current = resolve;
              login();
            }),
        )
      }
    >
      Google Takvim bağla
    </button>
  );
}
function Accounts({ c }: { c: CalendarState }) {
  const [ready, setReady] = useState(false);
  const connectable = !!c.integrations?.calendar && !!__GOOGLE_CLIENT_ID__;
  return (
    <div className="card">
      <h3>Bağlı takvimler</h3>
      {c.accounts.map((a) => (
        <div className="bar" key={a.id}>
          <span>
            {a.accountName}
            <span className="meta">
              {a.needsReconnect
                ? "Erişim izni kaldırılmış. Takvimi yeniden bağla."
                : a.lastSyncedAt
                  ? "Son eşitleme: " +
                    new Date(a.lastSyncedAt).toLocaleString("tr-TR", {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: c.zone,
                    })
                  : "Henüz eşitlenmedi."}
            </span>
          </span>
          {c.disconnecting?.id === a.id ? (
            <div className="group">
              <button
                className="danger"
                disabled={c.busy}
                onClick={() => c.disconnect(a)}
              >
                Bağlantıyı kaldır
              </button>
              <button onClick={() => c.setDisconnecting(null)}>Vazgeç</button>
            </div>
          ) : (
            <button onClick={() => c.setDisconnecting(a)}>Kaldır…</button>
          )}
        </div>
      ))}
      {connectable ? (
        <div className="group">
          <GoogleOAuthProvider
            clientId={__GOOGLE_CLIENT_ID__}
            onScriptLoadSuccess={() => setReady(true)}
          >
            <ConnectButton c={c} ready={ready} />
          </GoogleOAuthProvider>
        </div>
      ) : (
        <p className="muted">
          Google Takvim bağlantısı bu kurulumda henüz yapılandırılmadı.
        </p>
      )}
    </div>
  );
}
function Notifications({
  configured,
  ...props
}: ScreenProps & { configured: boolean }) {
  const n = useNotifications(props, configured ? webPush : null);
  return (
    <div className="card">
      <div className="bar">
        <h3>Bildirimler</h3>
        {configured && webPush && (
          <button
            disabled={n.busy}
            onClick={() => (n.enabled ? n.disable() : n.enable())}
          >
            {n.enabled ? "Bu tarayıcıda kapat" : "Bu tarayıcıda aç"}
          </button>
        )}
      </div>
      {n.error && <p role="alert">{n.error}</p>}
      <p className="muted">
        {!configured
          ? "Bildirim gönderimi bu kurulumda henüz yapılandırılmadı."
          : !webPush
            ? "Bu tarayıcı bildirim alamıyor."
            : n.enabled
              ? "Randevu, görev ve plan hatırlatmaları bu tarayıcıya gelir."
              : "Hatırlatmaları almak için bildirimleri aç."}
      </p>
    </div>
  );
}
