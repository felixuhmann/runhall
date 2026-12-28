import { serve } from "@hono/node-server";
import { createApp } from "../src/controllers/app.ts";
import { screenServer } from "../src/controllers/screen-server.ts";
import { readEnv } from "../src/infra/env.ts";
import { runtimeOptions } from "../src/infra/options.ts";
import { runner } from "./runner.ts";

/** An API of its own that a test can kill. */
const { app } = createApp({ ...runtimeOptions(readEnv(process.env)), runner });
serve(
  {
    fetch: app.fetch,
    websocket: { server: screenServer() },
    port: Number(process.argv[2]),
    hostname: "127.0.0.1",
  },
  () => {
    console.info("Ready");
  },
);
