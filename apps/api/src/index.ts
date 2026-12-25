import { serve } from "@hono/node-server";
import { createApp } from "./controllers/app.ts";
import { readEnv } from "./infra/env.ts";
import { smtpMailer } from "./infra/smtp.ts";

const env = readEnv(process.env);
const { app, startJobs, close } = createApp({
  baseUrl: env.BASE_URL,
  databaseUrl: env.DATABASE_URL,
  authSecret: env.AUTH_SECRET,
  encryptionSecret: env.ENCRYPTION_KEY,
  privateModelOrigins: env.PRIVATE_MODEL_ORIGINS,
  clientIpHeader: env.CLIENT_IP_HEADER,
  rateLimit: env.NODE_ENV !== "development",
  mailer: smtpMailer({ url: env.SMTP_URL, from: env.MAIL_FROM }),
});
const server = serve({ fetch: app.fetch, port: env.API_PORT, hostname: "127.0.0.1" }, ({ port }) =>
  console.info("API listening on 127.0.0.1:" + port),
);
const stopJobs = startJobs();

function stop() {
  stopJobs();
  server.close(() => void close());
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
