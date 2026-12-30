import { serve } from "@hono/node-server";
import { enforceLimits, runSetup } from "./commands/commands.ts";
import { CONTROL_PORT } from "./contract.ts";
import { measureHome, removeUploads } from "./files.ts";
import { app } from "./http/app.ts";
import { onUpgrade } from "./http/viewers.ts";
import { goToSleep, idleSeconds, sleepWith } from "./lifecycle.ts";
import { settings } from "./settings.ts";
import { isOverdue } from "./takeover/driver.ts";
import { forgetOldRecording, fullRecording } from "./takeover/recording.ts";
import { endOverdueTakeover, stopRecording } from "./takeover/takeover.ts";

await removeUploads();
runSetup();
// Run outside the command queue so the first real command still gets any setup warning.
measureHome().catch(console.error);

const server = serve({ fetch: app.fetch, port: CONTROL_PORT, hostname: "0.0.0.0" });
server.on("upgrade", onUpgrade);
sleepWith(server);
process.on("SIGTERM", () => void goToSleep());

setInterval(() => {
  enforceLimits();
  if (isOverdue()) {
    endOverdueTakeover().catch(console.error);
  }
  const full = fullRecording();
  if (full !== null) {
    stopRecording(full).catch(console.error);
  }
  forgetOldRecording();
  if (idleSeconds() > settings.SLEEP_AFTER_SECONDS) {
    void goToSleep();
  }
}, 1000);
