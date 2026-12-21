import { defineConfig, loadEnv } from "vite";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, "../..", "");
  return {
    define: {
      __GOOGLE_CLIENT_ID__: JSON.stringify(env.GOOGLE_CLIENT_ID || ""),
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
