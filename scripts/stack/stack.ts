// Starts this checkout's own PostgreSQL and mail catcher, applies migrations and writes .env.
// Each checkout gets its own Compose project, ports, password and data. Safe to run again.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { parseEnv } from "node:util";
import { docker, dockerSocket } from "./docker.ts";
import { freePort } from "./free-port.ts";
import { searchModel } from "./search-model.ts";

const root = process.cwd();
const checkout = createHash("sha256").update(root).digest("hex").slice(0, 6);
const project =
  basename(root)
    .toLowerCase()
    .replaceAll(/[^a-z0-9]/gu, "-") +
  "-" +
  checkout;
const computerImage = "runhall-computer:" + checkout;
const saved: NodeJS.Dict<string> = existsSync(".env") ? parseEnv(readFileSync(".env", "utf8")) : {};
const secret = () => randomBytes(24).toString("hex");
const password = saved.DB_PASSWORD || secret();

const compose = (...args: Array<string>) =>
  execFileSync("docker", ["compose", "-p", project, ...args], {
    encoding: "utf8",
    env: { ...process.env, DB_PASSWORD: password },
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
const published = (service: string, port: number) =>
  compose("port", service, String(port)).split(":").at(-1);

if (process.argv[2] === "down") {
  compose("down");
} else if (process.argv[2] === "computer") {
  execFileSync("docker", ["build", "--tag", computerImage, "packages/computer"], {
    stdio: "inherit",
  });
} else {
  // First, because PostgreSQL keeps the password of its first start, and `.env` is written at the end.
  const model = await searchModel();
  compose("up", "-d", "--wait");
  // The image used to be another one, which sorted text in another way. An index from then misses rows.
  const sql = (query: string) =>
    compose("exec", "-T", "db", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-Atc", query);
  if (sql("SELECT datcollversion IS NULL FROM pg_database WHERE datname = 'postgres'") === "t") {
    sql("REINDEX DATABASE postgres");
    sql(
      "UPDATE pg_database SET datcollversion = pg_database_collation_actual_version(oid) WHERE datname = 'postgres'",
    );
  }
  const webPort = saved.WEB_PORT || (await freePort());
  const env = {
    ...saved,
    WEB_PORT: webPort,
    API_PORT: saved.API_PORT || (await freePort()),
    BASE_URL: "http://127.0.0.1:" + webPort,
    E2E_WEB_PORT: saved.E2E_WEB_PORT || (await freePort()),
    E2E_API_PORT: saved.E2E_API_PORT || (await freePort()),
    E2E_MODEL_PORT: saved.E2E_MODEL_PORT || (await freePort()),
    E2E_GITHUB_PORT: saved.E2E_GITHUB_PORT || (await freePort()),
    DB_PASSWORD: password,
    DATABASE_URL:
      "postgresql://postgres:" + password + "@127.0.0.1:" + published("db", 5432) + "/postgres",
    AUTH_SECRET: saved.AUTH_SECRET || secret(),
    ENCRYPTION_KEY: saved.ENCRYPTION_KEY || secret(),
    SEARCH_MODEL: model,
    SMTP_URL: "smtp://127.0.0.1:" + published("mail", 1025),
    MAIL_FROM: saved.MAIL_FROM || "Runhall <runhall@localhost>",
    MAILPIT_URL: "http://127.0.0.1:" + published("mail", 8025),
    DOCKER_SOCKET: dockerSocket(),
    COMPUTER_IMAGE: computerImage,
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
  if (!docker("images", "--quiet", computerImage)) {
    process.stdout.write("\nAgents have no computers until you run pnpm run computer.\n");
  }
}
