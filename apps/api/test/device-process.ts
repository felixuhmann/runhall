import { serve } from "@hono/node-server";
import { createApp } from "../src/app/http.ts";
import { runtimeOptions } from "../src/app/options.ts";
import { screenServer } from "../src/app/sockets.ts";
import { readEnv } from "../src/platform/env.ts";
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
