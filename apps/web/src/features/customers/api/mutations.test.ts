import { expect, it } from "vite-plus/test";
import { countSentBesideAnEdit } from "@/lib/api/edits.fixtures";
import { useDeleteContact, useTrashCustomer } from "./mutations.ts";

it.each([
  { what: "deletes a contact", hook: () => useDeleteContact("forma", "ren") },
  {
    what: "moves a contact to Trash",
    hook: () => useTrashCustomer("forma", "contact", "ren"),
  },
  {
    what: "moves a company to Trash",
    hook: () => useTrashCustomer("forma", "company", "ren"),
  },
])("$what after the edits before", async ({ hook }) => {
  await expect(
    countSentBesideAnEdit("ren", hook, ({ mutateAsync }) => mutateAsync()),
  ).resolves.toEqual({ early: 0, late: 1 });
});
