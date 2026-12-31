import { vi } from "vite-plus/test";
import { claimedDatabase } from "../fresh-database.mts";

/** Every file of tests has a database of its own, because a worker takes every job in its database. */
await claimedDatabase("runhall_test_" + process.env.VITEST_POOL_ID);

// No wait gives up before this, because a busy computer can take that long.
const LEAST = 20_000;
const { waitFor } = vi;
vi.waitFor = (check, options = {}) => {
  const { timeout = 0, ...rest } = typeof options === "number" ? { timeout: options } : options;
  return waitFor(check, { ...rest, timeout: Math.max(timeout, LEAST) });
};
