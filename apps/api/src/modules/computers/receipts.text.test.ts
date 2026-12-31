import { describe, expect, it } from "vite-plus/test";
import { computerKey, publicAddresses, subnetOf } from "./docker.rules.ts";
import { cutOutput, TAIL } from "./output.rules.ts";
import { commandReceipt, toldOf } from "./receipts.text.ts";

/** What a computer answers about a log: 64 KB from an offset, or from as many bytes before its end. */
function part(log: Buffer, after: number) {
  const start = after < 0 ? Math.max(0, log.length + after) : after;
  const next = Math.min(start + 64 * 1024, log.length);
  return { output: log.toString("utf8", start, next), next, size: log.length };
}
function output(text: string | Buffer) {
  const log = Buffer.from(text);
  return cutOutput(part(log, 0), part(log, -TAIL));
}

describe("the output of a command", () => {
  it("stays whole up to 30,000 characters", () => {
    expect(output("x".repeat(30_000))).toBe("x".repeat(30_000));
  });

  it("loses its middle when it is longer, and says how much", () => {
    const long = "a".repeat(20_000) + "b".repeat(20_000);
    expect(output(long)).toBe(
      `${"a".repeat(10_000)}\n... The middle of 40000 bytes is left out ...\n${"b".repeat(20_000)}`,
    );
    // The start and the end were read apart from each other.
    expect(output("a".repeat(500_000) + "b".repeat(500_000))).toBe(
      `${"a".repeat(10_000)}\n... The middle of 1000000 bytes is left out ...\n${"b".repeat(20_000)}`,
    );
  });

  it("is whole when it is short, also when it is no text", () => {
    expect(output(Buffer.from([0xff]))).toBe("\uFFFD");
    expect(output(Buffer.alloc(30_000, 0xff))).toBe("\uFFFD".repeat(30_000));
  });

  it("has no character that nobody can see, except tabs and new lines", () => {
    expect(output("a\0b\u0007\tc\u0085\nd\u007F")).toBe("ab\tc\nd");
  });

  it("reads as a terminal shows it in the end", () => {
    const colours = "\u001B[32mok\u001B[0m\r\n10%\r55%\r100%\ndone\r\n";
    expect(output(colours)).toBe("ok\n100%\ndone\n");
  });

  it("is never cut inside a character", () => {
    const cut = output("a" + "📈".repeat(30_000));
    expect(cut.isWellFormed()).toBe(true);
  });
});

describe("what the model is told about a command", () => {
  const known = { kind: "known", log: "~/log", output: "done" } as const;
  it.each([
    [{ ...known, state: { state: "running" } }, /still running.*12-1.*done$/su],
    [
      { ...known, state: { state: "ended", exitCode: 3, milliseconds: 1 } },
      /^Exit code 3\..*done$/su,
    ],
    [{ ...known, state: { state: "interrupted" } }, /Check what it did before you run it again/u],
    [{ kind: "unknown", problem: null }, /may have run.*Check what it did/u],
    [{ kind: "unknown", problem: "lost" }, /files of your computer are gone.*may have run/u],
    [{ kind: "off", problem: "lost" }, /Only a person can start it with an empty home folder/u],
    [{ kind: "refused", message: "No." }, /^No\.$/u],
  ] as const)("%o", (report, words) => {
    const command = { id: "12-1", command: "npm test" };
    const told = toldOf(commandReceipt(command, report));
    expect(told).toMatch(words);
    expect(told).not.toContain("npm test");
  });
});

it("gives each computer its own key, which another secret cannot make", () => {
  const key = computerKey("secret", "one");
  expect(key).toMatch(/^[a-f0-9]{64}$/u);
  expect(computerKey("secret", "one")).toBe(key);
  expect(computerKey("secret", "two")).not.toBe(key);
  expect(computerKey("other", "one")).not.toBe(key);
});

it("gives each computer a small network that starts at a multiple of eight", () => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const [, third, fourth] = /^198\.18\.(\d+)\.(\d+)\/29$/u.exec(subnetOf("id", attempt)) ?? [];
    expect(Number(third)).toBeLessThan(256);
    expect(Number(fourth) % 8).toBe(0);
    expect(Number(fourth)).toBeLessThan(256);
  }
  expect(new Set([0, 1, 2, 3].map((attempt) => subnetOf("id", attempt))).size).toBe(4);
});

const at = (address: string) => ({ address, family: "IPv4" as const });

it("closes the public addresses of the server, and leaves out those that are closed anyway", () => {
  const interfaces = {
    eth0: [at("203.0.113.7"), at("192.168.1.20")],
    br0: [at("172.18.0.1"), at("198.18.3.9")],
    lo: [at("127.0.0.1"), { address: "2001:db8::7", family: "IPv6" as const }],
  };
  expect(publicAddresses(interfaces)).toEqual(["203.0.113.7"]);
});
