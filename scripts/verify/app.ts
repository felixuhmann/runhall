// Runs one throwaway copy of the app for a person or an agent to drive by hand. It has its own
// ports, a new unclaimed database, scripted models and its own browser settings. How to use it is in the verify-runhall skill.
import { existsSync } from "node:fs";
import { computer } from "./computer.ts";
import { doctor, down, up } from "./instance.ts";
import { link, mail } from "./mail.ts";
import { as, proof, see } from "./people.ts";
import { runner } from "./runner.ts";

const commands: Record<string, ((...args: Array<string>) => Promise<void> | void) | undefined> = {
  up,
  doctor,
  as,
  see,
  mail,
  link,
  proof,
  computer,
  runner,
  down,
};
const [name = "", ...args] = process.argv.slice(2);
try {
  const command = commands[name];
  if (!command) {
    throw new Error("Use one of: " + Object.keys(commands).join(", "));
  }
  if (!existsSync(".env")) {
    throw new Error("Run pnpm run stack first.");
  }
  process.loadEnvFile(".env");
  await command(...args);
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + "\n");
  process.exitCode = 1;
}
