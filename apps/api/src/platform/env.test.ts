import { expect, it } from "vite-plus/test";
import { readEnv } from "./env.ts";

const complete = {
  BASE_URL: "https://runhall.example/",
  DATABASE_URL: "postgresql://localhost/runhall",
  AUTH_SECRET: "s".repeat(32),
  ENCRYPTION_KEY: "k".repeat(32),
  SEARCH_MODEL: "/models/search",
  SMTP_URL: "smtp://localhost:1025",
  MAIL_FROM: "runhall@runhall.example",
  CLIENT_IP_HEADER: "x-real-ip",
};

it("reads a complete environment", () => {
  expect(readEnv(complete)).toMatchObject({ BASE_URL: "https://runhall.example", API_PORT: 4300 });
});

it("names what is missing or wrong without repeating values", () => {
  expect(() => readEnv({ ...complete, DATABASE_URL: "", AUTH_SECRET: "too-short" })).toThrow(
    /^Fix the environment\. DATABASE_URL is missing\. AUTH_SECRET: (?!.*too-short)/u,
  );
});

it("needs an encryption key of its own", () => {
  expect(() => readEnv({ ...complete, ENCRYPTION_KEY: "" })).toThrow("ENCRYPTION_KEY is missing");
  expect(() => readEnv({ ...complete, ENCRYPTION_KEY: "too-short" })).toThrow("ENCRYPTION_KEY: ");
});

const origins = (list: string) =>
  readEnv({ ...complete, PRIVATE_MODEL_ORIGINS: list }).PRIVATE_MODEL_ORIGINS;

it("allows private model origins only when each one is exact", () => {
  expect(origins("")).toEqual([]);
  expect(origins("http://127.0.0.1:11434, https://models.internal")).toEqual([
    "http://127.0.0.1:11434",
    "https://models.internal",
  ]);
  for (const list of [
    "127.0.0.1:11434",
    "http://127.0.0.1:11434/v1",
    "http://127.0.0.1:11434/",
    "ftp://a",
  ]) {
    expect(() => origins("https://models.internal," + list)).toThrow(
      "PRIVATE_MODEL_ORIGINS: needs exact origins",
    );
  }
});

it("runs without computers, and needs both the socket and the image for them", () => {
  const socket = { DOCKER_SOCKET: "/var/run/docker.sock" };
  expect(readEnv(complete)).toMatchObject({ COMPUTERS_AWAKE: 8 });
  expect(readEnv({ ...complete, ...socket, COMPUTER_IMAGE: "runhall-computer" })).toMatchObject(
    socket,
  );
  expect(() => readEnv({ ...complete, ...socket })).toThrow("COMPUTER_IMAGE is missing");
  expect(() => readEnv({ ...complete, COMPUTER_IMAGE: "runhall-computer" })).toThrow(
    "COMPUTER_IMAGE: goes together with DOCKER_SOCKET",
  );
  expect(() =>
    readEnv({ ...complete, DOCKER_SOCKET: "tcp://127.0.0.1", COMPUTER_IMAGE: "a" }),
  ).toThrow("DOCKER_SOCKET: needs the path of a socket");
});

it("needs the proxy's client address header everywhere but in development", () => {
  const direct = { ...complete, CLIENT_IP_HEADER: "" };
  expect(() => readEnv(direct)).toThrow("CLIENT_IP_HEADER is missing");
  expect(() => readEnv({ ...direct, NODE_ENV: "production" })).toThrow("CLIENT_IP_HEADER");
  expect(readEnv({ ...direct, NODE_ENV: "development" }).CLIENT_IP_HEADER).toBeUndefined();
});
