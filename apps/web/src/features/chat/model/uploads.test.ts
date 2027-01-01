import { FILE_LIMIT, FILE_SIZE_LIMIT } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { thoseThatFit, whyNotReady } from "./uploads.ts";

const file = (name: string, size = 1) => ({ name, size });

describe("the files of a message", () => {
  it("are ready once each has arrived", () => {
    expect(whyNotReady([])).toBeNull();
    expect(whyNotReady([{ state: "ready" }])).toBeNull();
    expect(whyNotReady([{ state: "failed" }, { state: "ready" }])).toMatch(/Try it again/u);
    expect(whyNotReady([{ state: "failed" }, { state: "uploading" }])).toMatch(/still uploading/u);
  });

  it("are all taken while there is room", () => {
    const chosen = [file("one"), file("other", FILE_SIZE_LIMIT)];
    expect(thoseThatFit(chosen, 0)).toEqual({ fitting: chosen, problem: null });
  });

  it("leave out what is too large or too much, and say both", () => {
    const [one, other, large] = [file("one"), file("other"), file("film", FILE_SIZE_LIMIT + 1)];
    expect(thoseThatFit([one, large, other], FILE_LIMIT - 1)).toEqual({
      fitting: [one],
      problem: `A file can have up to 25 MB, so film was left out. A message can have up to ${FILE_LIMIT} files, so the last ones were left out.`,
    });
  });
});
