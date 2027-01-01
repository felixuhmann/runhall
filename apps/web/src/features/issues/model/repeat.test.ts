import { expect, it } from "vite-plus/test";
import { repeatOf } from "./repeat.ts";

it("tells the agent to read the issue again and to add one like it", () => {
  const { name, instruction } = repeatOf({ number: 12, title: "Check backups" });
  expect(name).toBe("Check backups");
  expect(instruction).toContain("Create a new issue like #12 “Check backups”.");
  expect(instruction).toContain("Read #12 first");
});

it("shortens a title that is longer than a routine can be called", () => {
  const { name, instruction } = repeatOf({ number: 12, title: "Check ".repeat(20).trim() });
  expect(name).toBe(`${"Check ".repeat(13)}C…`);
  expect(instruction).toContain("Check ".repeat(20).trim());
});

it("leaves out an emoji that does not fit as a whole", () => {
  for (const emoji of ["🦊", "👩‍💻"]) {
    const { name } = repeatOf({ number: 12, title: `${"a".repeat(78)}${emoji} and more` });
    expect(name).toBe(`${"a".repeat(78)}…`);
  }
});
