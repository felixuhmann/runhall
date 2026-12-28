import { createHash } from "node:crypto";

const program = new TextEncoder().encode("the program");

/** What the API gives out in tests. The browser journeys use the real one. */
export const runner = {
  version: createHash("sha256").update(program).digest("hex"),
  program,
  package: new TextEncoder().encode("the package"),
};
