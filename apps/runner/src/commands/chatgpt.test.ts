import { expect, it } from "vite-plus/test";
import { computer } from "../../test/signs-in.ts";
import { chatgpt } from "./chatgpt.ts";

it("ends when someone pressed Ctrl-C while its page was still opening", async () => {
  const { host, id } = await computer();
  const said: Array<string> = [];
  const opened: Array<string> = [];
  const run: typeof host.run = (command) => {
    opened.push(command);
    return Promise.resolve(null);
  };
  await chatgpt({ ...host, hasDesktop: true, run }, id, {
    signal: AbortSignal.abort(),
    say: (line) => {
      said.push(line);
    },
  });
  expect(said).toEqual(["Nothing changed."]);
  expect(opened).toEqual([]);
});
