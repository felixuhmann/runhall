import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { defineConfig } from "vite-plus";
export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [react(), tailwind()],
  server: {
    host: "127.0.0.1",
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:" + (process.env.API_PORT ?? 4300) },
  },
});
