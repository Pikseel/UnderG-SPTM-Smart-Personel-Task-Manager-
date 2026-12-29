import { useEffect, useRef } from "react";
import {
  Trophy,
  Compass,
  Heart,
  Flag,
  RefreshCw,
  Sun,
  Users,
} from "lucide-react";
import type { ScreenProps } from "../../../../packages/client-core";
import {
  useMissionBoard,
  type BoardAction,
} from "../../../../packages/client-core/mission";
import "./planning.css";
import "./mission.css";

const icons = {
  vision: Sun,
  main: Compass,
  value: Heart,
  role: Users,
  goal: Flag,
  log: Trophy,
};
export function MissionScreen(props: ScreenProps) {
  const board = useMissionBoard(props);
  const { busy, error, editor } = board;
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = modal.current;
    if (editor && node && !node.open) node.showModal();
  }, [editor?.kind]);
  function actions(list: BoardAction[]) {
    return list.length ? (
      <div className="group">
        {list.map((action) => (
          <button
            key={action.title}
            className={action.primary ? "primary" : ""}
            disabled={busy}
            onClick={action.press}
          >
            {action.title}
          </button>
        ))}
      </div>
    ) : null;
  }
  return (
    <div className="planner mission-board">
      <div className="bar">
        <strong>Vizyon panosu</strong>
        <button disabled={busy} onClick={board.refresh}>
          <RefreshCw size={16} />
          Yenile
        </button>
      </div>
      {!editor && (
        <>
          {error && <p role="alert">{error}</p>}
          {(busy || board.status) && (
            <p role="status">{busy ? "Yükleniyor…" : board.status}</p>
          )}
        </>
      )}
      {board.ready && (
        <div className="mission-grid">
          {board.sections.map((s) => {
            const Icon = icons[s.key];
            return (
              <div className={"card area-" + s.key} key={s.key}>
                <div className="bar">
                  <h3>
                    <Icon aria-hidden size={21} />
                    {s.title}
                  </h3>
                  {actions(s.actions)}
                </div>
                {s.items.length === 0 ? (
                  <p>{s.empty}</p>
                ) : (
                  <ul>
                    {s.items.map((item) => (
                      <li
                        key={item.id}
                        style={{
                          marginInlineStart: Math.min(4, item.depth ?? 0) * 16,
                        }}
                        className={item.depth ? "branch" : ""}
                      >
                        <strong>{item.title}</strong>
                        {item.description && <p>{item.description}</p>}
                        {item.detail && <small>{item.detail}</small>}
                        {actions(item.actions)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
      {editor && (
        <dialog
          ref={modal}
          aria-labelledby="editor-heading"
          onCancel={(event) => {
            event.preventDefault();
            board.close();
          }}
        >
          <form
            className="card"
            onSubmit={(event) => {
              event.preventDefault();
              if (!board.confirming) void board.save();
            }}
          >
            <h3 id="editor-heading">{board.title}</h3>
            {editor.draft && (
              <p>
                Taslağı düzenleyebilirsin. Kaydettiğinde ana misyonun
                güncellenir.
              </p>
            )}
            {editor.kind === "history" ? (
              <>
                <strong>Şu anki misyon</strong>
                <p>{editor.text}</p>
                {board.history.length === 0 ? (
                  <p>Henüz önceki bir sürüm yok.</p>
                ) : (
                  <ul>
                    {board.history.map((h) => (
                      <li key={h.id}>
                        <strong>{h.date}</strong>
                        <p>{h.text}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : board.confirming ? (
              <p>
                “{editor.name || editor.text}” kaydını
                {editor.kind === "sub" ? " geçmişiyle birlikte" : ""} kalıcı
                olarak silmek istiyor musun?
              </p>
            ) : (
              board.controls.map((f) => {
                const common = {
                  value: editor[f.key],
                  required: !f.optional,
                  disabled: busy,
                  onChange: (event: { target: { value: string } }) =>
                    board.change(f.key, event.target.value),
                };
                return (
                  <label key={f.key}>
                    {f.label}
                    {f.options ? (
                      <select {...common}>
                        {f.options.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : f.long ? (
                      <textarea
                        {...common}
                        maxLength={f.max}
                        rows={f.key === "text" ? 7 : 3}
                      />
                    ) : (
                      <input
                        {...common}
                        maxLength={f.max}
                        type={f.key === "targetDate" ? "date" : "text"}
                      />
                    )}
                  </label>
                );
              })
            )}
            {error && <p role="alert">{error}</p>}
            <div className="group">
              {board.confirming ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    className="danger"
                    onClick={board.remove}
                  >
                    Kalıcı olarak sil
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => board.confirm(false)}
                  >
                    Vazgeç
                  </button>
                </>
              ) : (
                <>
                  {editor.kind !== "history" && (
                    <button type="submit" disabled={busy} className="primary">
                      {busy ? "İşleniyor…" : board.submit}
                    </button>
                  )}
                  <button type="button" disabled={busy} onClick={board.close}>
                    {editor.kind === "history" ? "Kapat" : "İptal"}
                  </button>
                  {board.canDelete && (
                    <button
                      className="danger"
                      type="button"
                      disabled={busy}
                      onClick={() => board.confirm(true)}
                    >
                      Sil
                    </button>
                  )}
                </>
              )}
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
