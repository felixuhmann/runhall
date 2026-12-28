import { screenServer } from "./controllers/screen-server.ts";
import { serve } from "@hono/node-server";
import { createApp } from "./controllers/app.ts";
import { readEnv } from "./infra/env.ts";
import { runtimeOptions } from "./infra/options.ts";
import { readRunner } from "./infra/runner-files.ts";

const env = readEnv(process.env);
const options = runtimeOptions(env);
// Loads the model, so that the first search does not wait and a missing one shows now.
await options.embed("Ready");
const { app, startJobs, endStreams, close } = createApp({
  ...options,
  clientIpHeader: env.CLIENT_IP_HEADER,
  runner: readRunner(),
});
const server = serve(
  {
    fetch: app.fetch,
    websocket: { server: screenServer() },
    port: env.API_PORT,
    hostname: "127.0.0.1",
  },
  ({ port }) => console.info("API listening on 127.0.0.1:" + port),
);
const stopJobs = startJobs();

function stop() {
  stopJobs();
  endStreams();
  server.close(() => void close());
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
