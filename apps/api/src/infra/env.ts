import { z } from "zod";

const schema = z.object({
  BASE_URL: z.url({ protocol: /^https?$/u }).transform((value) => new URL(value).origin),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(4300),
  DATABASE_URL: z.string(),
  AUTH_SECRET: z.string().min(32),
  SMTP_URL: z.url({ protocol: /^smtps?$/u }),
  MAIL_FROM: z.string(),
  CLIENT_IP_HEADER: z.string().optional(),
  NODE_ENV: z.string().optional(),
});

/** Stops startup with the names of the variables to fix. Their values stay out of the message. */
export function readEnv(source: Record<string, string | undefined>) {
  const filled = Object.fromEntries(Object.entries(source).filter(([, value]) => value));
  const { data, error } = schema.safeParse(filled);
  if (error) {
    const problems = error.issues.map(
      ({ path, message }) =>
        path.join(".") + (filled[path.join(".")] ? ": " + message : " is missing"),
    );
    throw new Error("Fix the environment. " + problems.join(". "));
  }
  return data;
}
