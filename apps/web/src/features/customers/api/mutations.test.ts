import { expect, it } from "vite-plus/test";
import { countSentBesideAnEdit } from "@/lib/api/edits.fixtures";
import { useDeleteContact, useTrashCustomer } from "./mutations.ts";

it.each([
  { what: "deletes a contact", useChangeOfIt: () => useDeleteContact("forma", "ren").mutateAsync },
  {
    what: "moves a contact to Trash",
    useChangeOfIt: () => useTrashCustomer("forma", "contact", "ren").mutateAsync,
  },
  {
    what: "moves a company to Trash",
    useChangeOfIt: () => useTrashCustomer("forma", "company", "ren").mutateAsync,
  },
])("$what after the edits before", async ({ useChangeOfIt }) => {
  await expect(countSentBesideAnEdit("ren", useChangeOfIt)).resolves.toEqual({ early: 0, late: 1 });
});
