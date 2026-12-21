import { Download, RefreshCw, Trash2 } from "lucide-react";
import type { ScreenProps } from "../../../../packages/client-core";
import {
  fields,
  days,
  useSettings,
} from "../../../../packages/client-core/settings";
import "./settings.css";

export function SettingsScreen(props: ScreenProps) {
  const s = useSettings(props, async (file) => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "sptm-" + file.exportedAt.slice(0, 10) + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return true;
  });
  return (
    <div className="preferences" aria-busy={s.busy}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void s.save();
        }}
      >
        <div className="pref-head">
          <h3>Planlama ve hatırlatmalar</h3>
          <button type="button" disabled={s.busy} onClick={s.refresh}>
            <RefreshCw /> Yenile
          </button>
        </div>
        <fieldset disabled={s.busy}>
          {s.form &&
            fields.map(([key, label, type]) => (
              <label key={key}>
                {label}
                {type === "day" ? (
                  <select
                    value={s.form![key]}
                    onChange={(e) => s.set(key, e.target.value)}
                  >
                    {days.map((d, i) => (
                      <option key={d} value={i + 1}>
                        {d}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={type}
                    required
                    value={s.form![key]}
                    onChange={(e) => s.set(key, e.target.value)}
                    min={type === "number" ? 0 : undefined}
                    max={type === "number" ? 10080 : undefined}
                  />
                )}
              </label>
            ))}
          {s.switches.map(({ key, label, value, toggle }) => (
            <label key={key} className="setting-switch">
              <input
                type="checkbox"
                checked={value}
                onChange={(event) => toggle(event.target.checked)}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <div className="pref-head">
          <button className="primary" disabled={s.busy || !s.dirty}>
            Kaydet
          </button>
          <span role="status">{s.busy ? "İşleniyor…" : s.status}</span>
        </div>
        {s.error && <p role="alert">{s.error}</p>}
      </form>
      <article>
        <h3>Hesap ve veriler</h3>
        <p>
          JSON dosyası kişisel notlarını ve planlarını okunabilir biçimde
          içerir. Güvenli bir yerde sakla.
        </p>
        <button disabled={s.busy || !s.form} onClick={s.exportData}>
          <Download /> Verilerimi indir
        </button>
        <hr />
        {s.confirming ? (
          <div role="group" aria-label="Silme onayı">
            <p role="alert">
              Hesabın, tüm planların ve notların kalıcı olarak silinecek. Bu
              işlemi geri alamazsın. Devam etmek istiyor musun?
            </p>
            <div className="pref-head">
              <button autoFocus onClick={() => s.setConfirming(false)}>
                Vazgeç
              </button>
              <button className="danger" onClick={s.remove}>
                Evet, kalıcı olarak sil
              </button>
            </div>
          </div>
        ) : (
          <button
            className="danger"
            disabled={s.busy || !s.form}
            onClick={() => s.setConfirming(true)}
          >
            <Trash2 />
            Hesabımı ve verilerimi sil
          </button>
        )}
      </article>
    </div>
  );
}
