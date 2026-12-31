import { expect, it } from "vite-plus/test";
import { partOf } from "./text-part.ts";

it("gives a long text in parts that make the whole again, with no character halved", () => {
  for (const text of ["x".repeat(19_999) + "🎉" + "y".repeat(30_000), "🎉".repeat(25_000)]) {
    let read = "";
    for (let from: number | undefined = 0; from !== undefined;) {
      const { text: part, more } = partOf(text, from);
      read += part;
      from = more === undefined ? undefined : Number(/from: (\d+)/u.exec(more)?.[1]);
    }
    expect(read).toBe(text);
  }
});
