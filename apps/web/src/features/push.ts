import type { PushGateway } from "../../../../packages/client-core/calendar";

declare const __FIREBASE__: {
  config: Record<string, string>;
  vapidKey: string;
} | null;
const key = "sptm.push";

async function messaging() {
  // Loaded on demand: most visits never open the notification settings.
  const [{ initializeApp, getApps }, sdk] = await Promise.all([
    import("@firebase/app"),
    import("@firebase/messaging"),
  ]);
  const app = getApps()[0] ?? initializeApp(__FIREBASE__!.config);
  return { sdk, client: sdk.getMessaging(app) };
}
const supported =
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

// Null when this browser or installation cannot receive web push.
export const webPush: PushGateway | null =
  __FIREBASE__ && supported
    ? {
        current: async () =>
          Notification.permission === "granted"
            ? localStorage.getItem(key)
            : null,
        async enable() {
          if ((await Notification.requestPermission()) !== "granted")
            return null;
          await navigator.serviceWorker.register("/push-sw.js");
          const { sdk, client } = await messaging();
          const token = await sdk.getToken(client, {
            vapidKey: __FIREBASE__!.vapidKey,
            serviceWorkerRegistration: await navigator.serviceWorker.ready,
          });
          localStorage.setItem(key, token);
          return { token, channel: "WEB_PUSH" };
        },
        async disable() {
          localStorage.removeItem(key);
          const { sdk, client } = await messaging();
          await sdk.deleteToken(client);
        },
      }
    : null;
