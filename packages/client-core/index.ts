import { useEffect, useState } from "react";
import {
  routes,
  type Operations,
  type LoginResponse,
  type Session,
  type Screen,
} from "../contracts";
export interface TokenStore {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
}
export class RequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export class ApiClient {
  constructor(
    private base: string,
    private store?: TokenStore,
  ) {}
  onExpired?: () => void;
  async clearSession() {
    this.onExpired?.();
    await this.store?.clear();
  }
  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await this.store?.get();
    const response = await fetch(this.base + path, {
      method,
      credentials: this.store ? "omit" : "include",
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      if (response.status === 401) await this.clearSession();
      const data = await response.json().catch(() => null);
      throw new RequestError(
        response.status,
        data?.error?.code || "HTTP",
        data?.error?.message || "Sunucu yanıt vermedi.",
      );
    }
    return response.status === 204 ? (undefined as T) : response.json();
  }
  call<K extends keyof Operations>(
    key: K,
    params: Operations[K]["params"],
    input: Operations[K]["input"],
  ): Promise<Operations[K]["output"]> {
    const route = routes[key];
    let path: string = route.path;
    for (const [k, v] of Object.entries(params ?? {}))
      path = path.replace(":" + k, encodeURIComponent(String(v)));
    if (route.method === "GET" && input) {
      path +=
        "?" +
        Object.entries(input)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => k + "=" + encodeURIComponent(String(v)))
          .join("&");
    }
    return this.request(
      route.method,
      path,
      route.method === "GET" ? undefined : input,
    );
  }
  async signIn(googleIdToken: string) {
    const data: LoginResponse = await this.call("signIn", undefined, {
      client: this.store ? "android" : "web",
      googleIdToken,
    });
    if (this.store) {
      if (!data.token) throw new Error("Oturum alınamadı.");
      await this.store.set(data.token);
    }
    return data.session;
  }
  async removeAccount(updatedAt: string) {
    await this.call("deleteAllData", undefined, { updatedAt, confirmed: true });
    await this.clearSession();
  }
  async signOut() {
    // The server clears an HttpOnly cookie. Android keeps its bearer token locally.
    if (this.store) return this.clearSession();
    await this.call("signOut", undefined, undefined);
    this.onExpired?.();
  }
}
export type ScreenProps = {
  session: Session;
  api: ApiClient;
  navigate: (screen: Screen) => void;
  updateTimeZone: (zone: string) => void;
};
export function useAccount(api: ApiClient) {
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [screen, navigate] = useState<Screen>("today");
  function reset() {
    setSession(null);
    navigate("today");
  }
  async function run(work: () => Promise<Session | null>, restore = false) {
    setBusy(true);
    setError("");
    try {
      setSession(await work());
    } catch (e) {
      if (!(restore && e instanceof RequestError && e.status === 401)) {
        setError(
          e instanceof RequestError
            ? e.message
            : "Bağlantı kurulamadı. Tekrar deneyin.",
        );
      }
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    api.onExpired = reset;
    void run(() => api.call("session", undefined, undefined), true);
    return () => {
      api.onExpired = undefined;
    };
  }, [api]);
  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(
      () => {
        void api
          .clearSession()
          .catch(() => setError("Cihazdaki oturum temizlenemedi."));
      },
      Math.max(0, Date.parse(session.expiresAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [session, api]);
  return {
    session,
    screen,
    navigate,
    busy,
    error,
    setError,
    updateTimeZone: (timeZone: string) =>
      setSession((s) => (s ? { ...s, timeZone } : s)),
    signIn: (token: string) => run(() => api.signIn(token)),
    signOut: () =>
      run(async () => {
        await api.signOut();
        navigate("today");
        return null;
      }),
  };
}
