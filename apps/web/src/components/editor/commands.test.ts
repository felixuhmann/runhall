import { expect, it } from "vite-plus/test";
import { blocksFor } from "./commands.ts";

const names = (typed: string) => blocksFor(typed).map(({ label }) => label);

it("offers only the blocks that fit, also by another word for them", () => {
  expect(names("todo")).toEqual(["Task list"]);
  expect(names("outline")).toEqual([]);
});

it("puts a name before a group, and its beginning before its middle", () => {
  expect(names("block")[0]).toBe("Code block");
  expect(names("di")[0]).toBe("Divider");
});
