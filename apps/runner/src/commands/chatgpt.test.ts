import { expect, it } from "vite-plus/test";
import { computer } from "../../test/signs-in.ts";
import { chatgpt } from "./chatgpt.ts";

it("ends when someone pressed Ctrl-C while its page was still opening", async () => {
  const { host, id } = await computer();
  const said: Array<string> = [];
  await chatgpt(host, id, {
    signal: AbortSignal.abort(),
    say: (line) => {
      said.push(line);
    },
  });
  expect(said.at(-1)).toBe("Nothing changed.");
});
