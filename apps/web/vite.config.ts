import { defineConfig, loadEnv } from "vite";
// Public Firebase web settings; push stays hidden until both values are given.
function firebase(config?: string, vapidKey?: string) {
  if (!config?.trim() || !vapidKey) return null;
  try {
    return { config: JSON.parse(config), vapidKey };
  } catch {
    throw new Error("FIREBASE_WEB_CONFIG geçerli bir JSON değil.");
  }
}
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, "../..", "");
  return {
    define: {
      __GOOGLE_CLIENT_ID__: JSON.stringify(env.GOOGLE_CLIENT_ID || ""),
      __FIREBASE__: JSON.stringify(
        firebase(env.FIREBASE_WEB_CONFIG, env.FIREBASE_VAPID_KEY),
      ),
    },
    server: {
      strictPort: true,
      port: 5173,
      proxy: {
        "/api": env.API_PROXY_TARGET || "http://127.0.0.1:" + (env.PORT || 3000),
      },
      watch: env.API_PROXY_TARGET ? { usePolling: true, interval: 500 } : undefined,
    },
  };
});
