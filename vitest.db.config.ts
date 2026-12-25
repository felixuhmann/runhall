import { defineConfig } from "vite-plus";

// Tests against the PostgreSQL and mail catcher that `pnpm run stack` starts.
export default defineConfig({
  test: { include: ["apps/**/*.db.test.ts", "packages/**/*.db.test.ts"] },
});
