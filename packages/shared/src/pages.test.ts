import { describe, expect, it } from "vite-plus/test";
import { linkedPageIds } from "./pages.ts";

const [a, b] = ["0192f0a0-0000-7000-8000-00000000000a", "0192f0a0-0000-7000-8000-00000000000b"];

describe("the pages a text links to", () => {
  it("names each once, whether its link has words or follows the title", () => {
    expect(
      linkedPageIds(`See <page:${b}>, [A](page:${a}) and [B](page:${b.toUpperCase()}).`),
    ).toEqual([b, a]);
  });

  it("leaves out other addresses", () => {
    expect(linkedPageIds(`[x](https://a.example/${a}) page:1 homepage:${a}`)).toEqual([]);
  });
});
