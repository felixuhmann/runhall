import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vite-plus/test";
import { codexDesk, harnesses } from "../test/desk.ts";
import { JPEG } from "../test/picture.ts";

const shown = (tool: string, jpeg: string | null) => ({ about: `Picture from ${tool}.`, jpeg });
/** How often a request of the model has each of these. */
const timesIn = (asked: unknown, ...parts: Array<string>) =>
  parts.map((part) => JSON.stringify(asked).split(part).length - 1);

describe.each(Object.entries(harnesses))("%s", { timeout: 40_000 }, (name, desk) => {
  const image = name === "claude" ? '"type":"image"' : '"type":"input_image"';

  it("shows its model the pictures that a turn begins with, also when its session is gone", async () => {
    const { turn, api, begin } = await desk([{ text: "I see it." }, { text: "Still there." }]);
    // As large as one can be.
    const bytes = Buffer.concat([Buffer.from(JPEG, "base64"), Buffer.alloc(4 * 1024 * 1024 - 620)]);
    const pictures = [
      shown("screen_act", null),
      shown("browser_look", JPEG),
      shown("screen_look", bytes.toString("base64")),
    ];
    expect(await turn({ pictures }).outcome).toBeNull();
    const session = name === "claude" ? randomUUID() : `${randomUUID()}:${randomUUID()}:gone`;
    const prompt = [...begin.prompt, { role: "user", content: [{ type: "text", text: "Hurry" }] }];
    expect(await turn({ pictures, prompt, resume: { session, from: 1 } }).outcome).toBeNull();
    for (const asked of api.asked) {
      expect(
        timesIn(asked, "from screen_act", "from browser_look", "from screen_look", image),
      ).toEqual([1, 1, 1, 2]);
    }
    expect(timesIn(api.asked[1], "/help me", "Hurry")).toEqual([1, 1]);
  });

  it("shows its model a picture in the result of its call", async () => {
    const options = { picture: shown("screen_look", JPEG) };
    const code = String.raw`const lines = (await tools.search_pages({ query: "a" })).split("\n");
      image(lines.pop()); text(lines.join("\n"));`;
    const { turn, api } =
      name === "codex"
        ? await codexDesk([{ code }, { text: "I see it." }], options)
        : await desk([{ acts: [{ search: "a" }] }, { text: "I see it." }], options);
    expect(await turn().outcome).toBeNull();
    expect(api.asked).toHaveLength(2);
    expect(timesIn(api.asked[1], "Found ", "from screen_look", image)).toEqual([1, 1, 1]);
    expect(JSON.stringify(api.asked[1])).toContain(JPEG);
  });
});

it("leaves the model of Codex without a picture that its script does not show", async () => {
  const code = String.raw`text((await tools.search_pages({ query: "a" })).split("\n")[0]);`;
  const { turn, api } = await codexDesk([{ code }, { text: "I looked." }], {
    picture: shown("screen_look", JPEG),
  });
  expect(await turn().outcome).toBeNull();
  expect(timesIn(api.asked[1], "from screen_look", '"type":"input_image"')).toEqual([0, 0]);
}, 40_000);
