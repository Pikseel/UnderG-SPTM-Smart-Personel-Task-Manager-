import { createRoot } from "react-dom/client";
import { GoogleLogin, GoogleOAuthProvider } from "@react-oauth/google";
import {
  ArrowUpRight,
  Check,
  CheckCheck,
  CalendarDays,
  Clock3,
  Inbox,
  ListChecks,
  Compass,
  Calendar,
  Repeat2,
  Notebook,
  ChartNoAxesColumn,
  Settings,
  LogOut,
  LockKeyhole,
} from "lucide-react";
import { ApiClient, useAccount } from "../../../packages/client-core";
import { screens, type Screen } from "../../../packages/contracts";
import { features } from "./features";
import "./style.css";
declare const __GOOGLE_CLIENT_ID__: string;
const api = new ApiClient("/api");
const icons = {
  today: CalendarDays,
  inbox: Inbox,
  tasks: ListChecks,
  mission: Compass,
  calendar: Calendar,
  habits: Repeat2,
  week: Notebook,
  reports: ChartNoAxesColumn,
  settings: Settings,
};
function Brand() {
  return (
    <div className="brand">
      <b>
        <CheckCheck />
      </b>
      SPTM
    </div>
  );
}
function Illustration() {
  return (
    <div className="art" aria-hidden="true">
      <div className="sun" />
      <div className="orbit" />
      <div className="orbit second" />
      <div className="paper">
        <div className="binding" />
        <div className="paper-title">
          Bugün <span>✳</span>
        </div>
        {["Günü planla", "Öncelikleri belirle", "Kendine zaman ayır"].map(
          (task, i) => (
            <div className="line" key={task}>
              <i>{i < 2 && <Check size={16} />}</i>
              {task}
            </div>
          ),
        )}
      </div>
      <div className="stamp">
        <ArrowUpRight size={48} />
      </div>
    </div>
  );
}
function App() {
  const {
    session,
    screen,
    navigate,
    busy,
    error,
    setError,
    signIn,
    signOut,
    updateTimeZone,
  } = useAccount(api);
  const fail = () =>
    setError("Google ile giriş tamamlanamadı. Yeniden deneyin.");
  if (!session)
    return (
      <main className="welcome">
        <section>
          <Brand />
          <div className="intro">
            <h1>
              Gününü
              <br />
              sen <em>planla.</em>
            </h1>
            <p>Görevlerin, hedeflerin ve alışkanlıkların tek bir yerde.</p>
            {busy ? (
              <span role="status">Oturum kontrol ediliyor…</span>
            ) : __GOOGLE_CLIENT_ID__ ? (
              <GoogleOAuthProvider
                clientId={__GOOGLE_CLIENT_ID__}
                onScriptLoadError={fail}
              >
                <GoogleLogin
                  shape="pill"
                  size="large"
                  locale="tr"
                  onSuccess={(r) =>
                    r.credential ? void signIn(r.credential) : fail()
                  }
                  onError={fail}
                />
              </GoogleOAuthProvider>
            ) : (
              <aside>Giriş için Google istemci kimliğini yapılandırın.</aside>
            )}
            {error && <p role="alert">{error}</p>}
          </div>
          <small>
            <LockKeyhole size={15} /> Yalnızca hesap sahibi erişebilir.
          </small>
        </section>
        <Illustration />
      </main>
    );
  const Feature = features[screen];
  return (
    <main className="shell">
      <nav>
        <Brand />
        <div className="links">
          {(Object.keys(screens) as Screen[]).map((k) => {
            const Icon = icons[k];
            return (
              <button
                key={k}
                aria-current={k === screen ? "page" : undefined}
                onClick={() => navigate(k)}
              >
                <Icon />
                {screens[k]}
              </button>
            );
          })}
        </div>
        <button disabled={busy} onClick={signOut}>
          <LogOut />
          Çıkış yap
        </button>
      </nav>
      <section>
        <header>
          <span>{session.name}</span>
          <small>
            <Clock3 size={16} />
            {session.timeZone}
          </small>
        </header>
        {error && <p role="alert">{error}</p>}
        <h2>{screens[screen]}</h2>
        {Feature ? (
          <Feature
            api={api}
            session={session}
            navigate={navigate}
            updateTimeZone={updateTimeZone}
          />
        ) : (
          <article>
            {screen === "today" && (
              <strong>
                {new Intl.DateTimeFormat("tr-TR", {
                  dateStyle: "full",
                  timeZone: session.timeZone,
                }).format(new Date())}
              </strong>
            )}
            <p>Bu bölüm henüz kullanıma açılmadı.</p>
          </article>
        )}
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
