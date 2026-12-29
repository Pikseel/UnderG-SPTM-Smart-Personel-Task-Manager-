import { useRef, useEffect } from "react";
import { Mic, RefreshCw } from "lucide-react";
import type { ScreenProps } from "../../../../packages/client-core";
import {
  useEntries,
  modes,
  choices,
} from "../../../../packages/client-core/inbox";
import "./planning.css";

type Speech = new () => {
  lang: string;
  start(): void;
  onresult: (e: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onend: () => void;
  onerror: () => void;
};
const support = window as Window & {
  webkitSpeechRecognition?: Speech;
  SpeechRecognition?: Speech;
};
const Recognition =
  support.SpeechRecognition ?? support.webkitSpeechRecognition;
function listen() {
  return new Promise<string>((resolve, reject) => {
    if (!Recognition) return reject();
    const recognition = new Recognition();
    recognition.lang = "tr-TR";
    recognition.onresult = (e) => resolve(e.results[0][0].transcript);
    recognition.onerror = () => reject();
    recognition.onend = () => resolve("");
    recognition.start();
  });
}
export function TasksScreen(props: ScreenProps) {
  return <Entries {...props} taskList />;
}
export function InboxScreen(props: ScreenProps) {
  return <Entries {...props} taskList={false} />;
}
function Entries(props: ScreenProps & { taskList: boolean }) {
  const c = useEntries(props, props.taskList);
  const { form, busy } = c;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (form && dialog.current && !dialog.current.open)
      dialog.current.showModal();
  }, [form?.id]);
  const mission = c.main ? (
    <aside>
      <strong>Ana misyonum</strong>
      <p>{c.main}</p>
    </aside>
  ) : (
    <button type="button" onClick={() => props.navigate("mission")}>
      Önce misyonunu yaz
    </button>
  );
  return (
    <div className="planner mission-board">
      <div className="bar">
        <strong>{props.taskList ? "Aktif görevler" : "Hızlı kayıt"}</strong>
        <button disabled={busy} onClick={c.refresh}>
          <RefreshCw size={16} /> Yenile
        </button>
      </div>
      {!form && c.error && <p role="alert">{c.error}</p>}
      {!form && (busy || c.status) && (
        <p role="status">{busy ? "İşleniyor…" : c.status}</p>
      )}
      {props.taskList ? (
        <div className="card">
          {mission}
          <button
            disabled={busy || !c.main}
            className="primary"
            onClick={() => c.open("task")}
          >
            + Görev
          </button>
          {!c.tasks.length && !busy && <p>Henüz aktif bir görev yok.</p>}
          <ul>
            {c.tasks.map((t) => (
              <li key={t.id}>
                <strong>{t.title}</strong>
                <small>{t.details}</small>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <form
            className="card"
            onSubmit={(e) => {
              e.preventDefault();
              void c.capture();
            }}
          >
            <label>
              Aklında ne var?
              <input
                value={c.text}
                onChange={(e) => c.edit(e.target.value)}
                autoFocus
                maxLength={200}
                disabled={busy}
                placeholder="Örneğin sunum taslağını hazırla"
              />
            </label>
            <div className="group">
              <button className="primary" disabled={busy || !c.text.trim()}>
                Ekle
              </button>
              {Recognition && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => c.capture(listen)}
                >
                  <Mic size={18} />
                  Konuş ve kaydet
                </button>
              )}
            </div>
          </form>
          <div className="card">
            <h3>Bekleyenler ({c.inbox.length})</h3>
            {!c.inbox.length && !busy && <p>Gelen kutun boş.</p>}
            <ul>
              {c.inbox.map((i) => (
                <li key={i.id}>
                  <strong>{i.text}</strong>
                  <small>{i.when}</small>
                  <div className="group">
                    {choices.map((mode) => (
                      <button
                        key={mode}
                        disabled={busy}
                        className={mode === "discard" ? "danger" : ""}
                        onClick={() => c.open(mode, i)}
                      >
                        {modes[mode]}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
      {form && (
        <dialog
          ref={dialog}
          aria-labelledby="process-title"
          onCancel={(e) => {
            e.preventDefault();
            c.close();
          }}
        >
          <form
            className="card"
            onSubmit={(e) => {
              e.preventDefault();
              void c.save();
            }}
          >
            <h3 id="process-title">
              {form.mode === "discard"
                ? "Gelen kutusundan silinsin mi?"
                : modes[form.mode]}
            </h3>
            {form.mode === "task" && mission}
            {form.item && <p>{form.item.text}</p>}
            {c.fields.map((field) => {
              const common = {
                disabled: busy,
                value: form[field.key],
                onChange: (e: { target: { value: string } }) =>
                  c.change(field.key, e.target.value),
              };
              return (
                <label key={field.key}>
                  {field.label}
                  {field.options ? (
                    <select {...common}>
                      {field.options.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      {...common}
                      maxLength={field.max}
                      type={
                        field.key === "date"
                          ? "date"
                          : field.key === "start" || field.key === "end"
                            ? "time"
                            : "text"
                      }
                    />
                  )}
                </label>
              );
            })}
            {form.preview && (
              <aside>
                <strong>Bu notun üzerine yazılacak</strong>
                <p>{form.preview.text}</p>
              </aside>
            )}
            {form.preview === null && <p>Seçilen günde kayıtlı not yok.</p>}
            {c.error && <p role="alert">{c.error}</p>}
            <div className="group">
              <button
                disabled={busy || (form.mode === "task" && !c.main)}
                className={
                  form.mode === "discard" || form.preview ? "danger" : "primary"
                }
              >
                {c.submit}
              </button>
              <button type="button" disabled={busy} onClick={c.close}>
                İptal
              </button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
