import { endpoints } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { addPage, found, options, person, untilRead, work } from "./harness.ts";

it("reads on when the model fails on a passage, which is found by its words", async () => {
  const mira = await person("Mira");
  const workspaceId = await found(mira);
  await addPage(mira, workspaceId, { title: "One", body: "An unlucky text" });
  await addPage(mira, workspaceId, { title: "Time off", body: "Everyone has 27 vacation days." });
  await work({
    embed: (text) =>
      text.includes("unlucky") ? Promise.reject(new Error("Cannot read it")) : options.embed(text),
  });
  await untilRead();
  const pagesFor = async (query: string) =>
    (await mira.ask(endpoints.search, { workspaceId }, { query })).pages.map(({ title }) => title);
  await expect(pagesFor("unlucky")).resolves.toEqual(["One"]);
  await expect(pagesFor("How many holidays do employees get?")).resolves.toEqual(["Time off"]);
});
