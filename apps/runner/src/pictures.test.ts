import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vite-plus/test";
import { claudeDesk, harnesses } from "../test/desk.ts";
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
});

it("shows the model of Claude a picture in the result of its call", async () => {
  const { turn, api } = await claudeDesk(
    [{ calls: [["mcp__runhall__search_pages", { query: "a" }]] }, { text: "I see it." }],
    { picture: shown("screen_look", JPEG) },
  );
  expect(await turn().outcome).toBeNull();
  const results = api.asked[1]?.messages.flatMap(({ content }) =>
    Array.isArray(content) ? content : [],
  );
  const result = results?.find((it) => JSON.stringify(it).includes('"tool_result"'));
  expect(timesIn(result, "Found ", "from screen_look", '"type":"image"')).toEqual([1, 1, 1]);
  expect(api.asked).toHaveLength(2);
}, 40_000);
