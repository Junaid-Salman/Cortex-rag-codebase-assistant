import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Port 5173 with strictPort: the API only accepts the Host/Origin http://localhost:5173 by default (docs/api.md
// "Security model"); another port would get 403 FORBIDDEN_HOST. No changeOrigin, so the API sees Host: localhost:5173.
// The proxy targets 127.0.0.1 because "localhost" may resolve to ::1 while the API binds IPv4 only. No proxyTimeout:
// ask streams run for minutes. The preview server inherits the proxy and strictPort from `server`; only its port differs.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": { target: "http://127.0.0.1:3030" } },
  },
  preview: { port: 5173 },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.js"],
  },
});
