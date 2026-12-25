import { expect, it } from "vite-plus/test";
import { readEnv } from "./env.ts";

const complete = {
  BASE_URL: "https://runhall.example/",
  DATABASE_URL: "postgresql://localhost/runhall",
  AUTH_SECRET: "s".repeat(32),
  SMTP_URL: "smtp://localhost:1025",
  MAIL_FROM: "runhall@runhall.example",
  CLIENT_IP_HEADER: "",
};

it("reads a complete environment", () => {
  expect(readEnv(complete)).toMatchObject({ BASE_URL: "https://runhall.example", API_PORT: 4300 });
});

it("names what is missing or wrong without repeating values", () => {
  expect(() => readEnv({ ...complete, DATABASE_URL: "", AUTH_SECRET: "too-short" })).toThrow(
    /^Fix the environment\. DATABASE_URL is missing\. AUTH_SECRET: (?!.*too-short)/u,
  );
});
