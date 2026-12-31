import { expect, it } from "vite-plus/test";
import { repeatOf } from "./repeat.ts";

it("tells the agent to read the issue again and to add one like it", () => {
  const { name, instruction } = repeatOf("FOR-12", { title: "Check backups" });
  expect(name).toBe("Check backups");
  expect(instruction).toContain("Create a new issue like FOR-12 “Check backups”.");
  expect(instruction).toContain("Read FOR-12 first");
});
