import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";
const port = Number(process.env.WEB_PORT ?? 5173);

export default defineConfig({
  // Vite allows one server per cache folder. Each copy of the app on its own port gets its own.
  cacheDir: `node_modules/.vite/${port}`,
  resolve: { tsconfigPaths: true },
  plugins: [react(), tailwind()],
  server: {
    host: "127.0.0.1",
    port,
    strictPort: true,
    proxy: { "/api": { target: "http://127.0.0.1:" + (process.env.API_PORT ?? 4300), ws: true } },
  },
  // Takes the rest from `server`.
  preview: { port },
});
