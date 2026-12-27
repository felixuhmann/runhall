import { endpoints } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import {
  addPage,
  found,
  options,
  person,
  unrestricted,
  untilBlocked,
  untilRead,
  work,
} from "./harness.ts";

it("reads on past a passage that someone changes, and one that the model fails on", async () => {
  const mira = await person("Mira");
  const workspaceId = await found(mira);
  await addPage(mira, workspaceId, { title: "One", body: "An unlucky text" });
  await addPage(mira, workspaceId, { title: "Two", body: "The bakery bakes rye bread." });
  await addPage(mira, workspaceId, { title: "Time off", body: "Everyone has 27 vacation days." });
  const other = await found(mira);
  await addPage(mira, other, { title: "Other" });
  const pagesFor = async (query: string) =>
    (await mira.ask(endpoints.search, { workspaceId }, { query })).pages.map(({ title }) => title);
  await unrestricted(async (tx) => {
    await tx.$executeRaw`SELECT 1 FROM "passage" WHERE "heading" = 'Two' FOR UPDATE`;
    await unrestricted(async (inner) => {
      await inner.$executeRaw`SELECT 1 FROM "workspace" WHERE "id" = ${other}::uuid FOR UPDATE`;
      await work({
        embed: (text) =>
          text.includes("unlucky")
            ? Promise.reject(new Error("Cannot read it"))
            : options.embed(text),
      });
      await untilBlocked(inner);
      // The worker waits for the workspace. It must not have the passage meanwhile.
      await inner.$executeRaw`SELECT 1 FROM "passage" WHERE "heading" = 'Other' FOR UPDATE NOWAIT`;
    });
    await vi.waitFor(() =>
      expect(pagesFor("How many holidays do employees get?")).resolves.toEqual(["Time off"]),
    );
  });
  await untilRead();
  await expect(pagesFor("unlucky")).resolves.toEqual(["One"]);
  await expect(pagesFor("Where do we get a loaf from?")).resolves.toEqual(["Two"]);
});
