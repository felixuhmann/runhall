import { defineConfig } from "vite-plus";

// One file with everything in it, because only that one is copied out of the cache of npx. The package
// around it has a manifest of its own, so that npx has nothing to install from elsewhere.
export default defineConfig({
  pack: {
    entry: { runhall: "src/main.ts" },
    target: "node22",
    deps: { alwaysBundle: [/./u], onlyBundle: false },
    copy: "npm/package.json",
  },
});
