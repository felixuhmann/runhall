import { expect, it } from "vite-plus/test";
import { can, role, workspaceKind } from "./index.ts";
import type { Action } from "./index.ts";

it("grants exactly these actions", () => {
  const actions: Array<Action> = [
    "workspace.edit",
    "workspace.transfer",
    "people.manage",
    "models.manage",
  ];
  const granted = workspaceKind.options.flatMap((kind) =>
    role.options.map((held) => [
      kind + " " + held,
      actions.filter((action) => can({ role: held, kind }, action)),
    ]),
  );
  expect(Object.fromEntries(granted)).toEqual({
    "team owner": ["workspace.edit", "workspace.transfer", "people.manage", "models.manage"],
    "team admin": ["workspace.edit", "people.manage"],
    "team member": [],
    "private owner": ["workspace.edit", "models.manage"],
    "private admin": ["workspace.edit"],
    "private member": [],
  });
});
