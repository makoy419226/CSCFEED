import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiServerUrl = env.CSCFEED_API_URL || `http://127.0.0.1:${env.PORT || 5001}`;

  return {
    plugins: [react()],
    server: {
      host: "0.0.0.0",
      port: 5173,
      strictPort: true,
      allowedHosts: [".github.dev", ".githubpreview.dev", ".devtunnels.ms"],
      proxy: {
        "/api": {
          target: apiServerUrl,
          changeOrigin: true,
          configure(proxy) {
            proxy.on("proxyReq", (proxyReq, req) => {
              proxyReq.setHeader("x-forwarded-host", req.headers.host || "");
              proxyReq.setHeader("x-forwarded-proto", req.headers["x-forwarded-proto"] || (req.socket.encrypted ? "https" : "http"));
            });
          },
        },
      },
    },
  };
});
