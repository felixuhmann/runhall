import { describe, expect, test } from "vite-plus/test";
import { filterInput } from "./rfb.ts";

const greeting = Buffer.from("RFB 003.008\n\u0001\u0001", "latin1");
const key = Buffer.from([4, 1, 0, 0, 0, 0, 0, 97]);
const move = Buffer.from([5, 0, 0, 10, 0, 10]);
const press = Buffer.from([5, 1, 0, 10, 0, 10]);
const manyButtons = Buffer.from([5, 0x81, 0, 10, 0, 10, 1]);
const clipboard = Buffer.from([6, 0, 0, 0, 0, 0, 0, 2, 104, 105]);
const longKey = Buffer.from([255, 0, 0, 1, 0, 0, 0, 97, 0, 0, 0, 30]);
const resize = Buffer.concat([Buffer.from([251, 0, 5, 0, 4, 0, 1, 0]), Buffer.alloc(16)]);
/** Asks for encodings, one picture and an echo. */
const harmless = Buffer.concat([
  Buffer.from([2, 0, 0, 1, 0, 0, 0, 7]),
  Buffer.from([3, 1, 0, 0, 0, 0, 5, 0, 3, 32]),
  Buffer.from([248, 0, 0, 0, 0, 0, 0, 0, 1, 9]),
]);
const inputs = [key, move, press, manyButtons, clipboard, longKey];

function filter(isDriving: boolean) {
  const counted = { inputs: 0 };
  const pass = filterInput(
    () => isDriving,
    () => {
      counted.inputs += 1;
    },
  );
  return { pass, counted };
}

describe("filterInput", () => {
  test("passes the greeting step by step, because the screen answers each one", () => {
    const { pass } = filter(false);
    expect(pass(greeting.subarray(0, 12))).toEqual(greeting.subarray(0, 12));
    expect(pass(greeting.subarray(12, 13))).toEqual(greeting.subarray(12, 13));
    expect(pass(greeting.subarray(13))).toEqual(greeting.subarray(13));
  });

  test("lets a viewer look and a driver act, however the bytes are cut", () => {
    const sent = Buffer.concat([greeting, ...inputs, harmless, ...inputs, resize, harmless]);
    for (const size of [1, 5, 1000]) {
      const parts = Array.from({ length: Math.ceil(sent.length / size) }, (_, index) =>
        sent.subarray(index * size, (index + 1) * size),
      );
      expect(Buffer.concat(parts.map(filter(false).pass))).toEqual(
        Buffer.concat([greeting, harmless, harmless]),
      );
      expect(Buffer.concat(parts.map(filter(true).pass))).toEqual(
        Buffer.concat([greeting, ...inputs, harmless, ...inputs, harmless]),
      );
    }
  });

  test("counts keys and pressed buttons of the driver as activity, not a moving mouse", () => {
    const driver = filter(true);
    driver.pass(Buffer.concat([greeting, move, move, clipboard]));
    expect(driver.counted.inputs).toBe(0);
    driver.pass(Buffer.concat([key, longKey, press]));
    expect(driver.counted.inputs).toBe(3);
    const viewer = filter(false);
    viewer.pass(Buffer.concat([greeting, key, press]));
    expect(viewer.counted.inputs).toBe(0);
  });

  test("refuses what it cannot measure", () => {
    expect(() => filter(true).pass(Buffer.from("RFB 003.003\n"))).toThrow("3.8");
    const unknown = Buffer.concat([greeting, Buffer.from([99])]);
    expect(() => filter(true).pass(unknown)).toThrow("99");
    const huge = Buffer.concat([greeting, Buffer.from([6, 0, 0, 0, 0x7f, 0, 0, 0])]);
    expect(() => filter(true).pass(huge)).toThrow("too large");
  });
});
