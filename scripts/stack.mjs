// Starts this checkout's own PostgreSQL and mail catcher, applies migrations and writes .env.
// Each checkout gets its own Compose project, ports, password and data. Safe to run again.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { basename } from "node:path";
import { parseEnv } from "node:util";

const root = process.cwd();
const project =
  basename(root)
    .toLowerCase()
    .replaceAll(/[^a-z0-9]/gu, "-") +
  "-" +
  createHash("sha256").update(root).digest("hex").slice(0, 6);
const saved = existsSync(".env") ? parseEnv(readFileSync(".env", "utf8")) : {};
const secret = () => randomBytes(24).toString("hex");
const password = saved.DB_PASSWORD || secret();

const compose = (...args) =>
  execFileSync("docker", ["compose", "-p", project, ...args], {
    encoding: "utf8",
    env: { ...process.env, DB_PASSWORD: password },
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
const published = (service, port) => compose("port", service, String(port)).split(":").at(-1);

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve) => {
    server.close(resolve);
  });
  return port;
}

if (process.argv[2] === "down") {
  compose("down");
} else {
  compose("up", "-d", "--wait");
  const webPort = saved.WEB_PORT || (await freePort());
  const env = {
    ...saved,
    WEB_PORT: webPort,
    API_PORT: saved.API_PORT || (await freePort()),
    BASE_URL: "http://127.0.0.1:" + webPort,
    E2E_WEB_PORT: saved.E2E_WEB_PORT || (await freePort()),
    E2E_API_PORT: saved.E2E_API_PORT || (await freePort()),
    DB_PASSWORD: password,
    DATABASE_URL:
      "postgresql://postgres:" + password + "@127.0.0.1:" + published("db", 5432) + "/postgres",
    AUTH_SECRET: saved.AUTH_SECRET || secret(),
    SMTP_URL: "smtp://127.0.0.1:" + published("mail", 1025),
    MAIL_FROM: saved.MAIL_FROM || "Runhall <runhall@localhost>",
    MAILPIT_URL: "http://127.0.0.1:" + published("mail", 8025),
  };
  writeFileSync(
    ".env",
    Object.entries(env)
      .map(([key, value]) => key + '="' + value + '"\n')
      .join(""),
    { mode: 0o600 },
  );
  execFileSync("pnpm", ["--filter", "@company/db", "migrate"], {
    env: { ...process.env, DATABASE_URL: env.DATABASE_URL },
    stdio: "inherit",
  });
  process.stdout.write("\nApp   " + env.BASE_URL + "\nMail  " + env.MAILPIT_URL + "\n");
}
