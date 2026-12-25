import { expect, it } from "vite-plus/test";
import { can, role } from "./index.ts";
import type { Action } from "./index.ts";

it("grants exactly these actions", () => {
  const actions: Array<Action> = [
    "workspace.edit",
    "workspace.transfer",
    "people.manage",
    "models.manage",
  ];
  const granted = role.options.map((held) => [held, actions.filter((action) => can(held, action))]);
  expect(Object.fromEntries(granted)).toEqual({
    owner: ["workspace.edit", "workspace.transfer", "people.manage", "models.manage"],
    admin: ["workspace.edit", "people.manage"],
    member: [],
  });
});
