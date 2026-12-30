import { once } from "node:events";
import { createServer } from "node:http";
import { DEVICE_HEADER } from "@company/shared";
import { expect, it, onTestFinished, vi } from "vite-plus/test";
import { z } from "zod";
import { readOrigin } from "./pairing.ts";
import { stayConnected, waitAfter } from "./socket.ts";
import { openTurns } from "../turns/turns.ts";

const noTurns = () => openTurns([], { say: vi.fn(), stayAwake: () => vi.fn() });

it("sends the key over HTTPS only, except to a computer nearby", () => {
  for (const address of [
    "https://runhall.example/some/page?x=1",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://studio.local",
    "http://192.168.1.20:8080",
    "http://10.1.2.3",
    "http://172.31.0.1",
    "http://[::1]:3000",
    "http://[fd00::1]",
  ]) {
    expect(readOrigin(address)).toBe(new URL(address).origin);
  }
  for (const address of [
    "http://runhall.example",
    "http://8.8.8.8",
    "http://172.32.0.1",
    "http://10.0.0.1.example.com",
    "http://localhost.example.com",
    "http://[2001:db8::1]",
    "ftp://localhost",
    "file:///etc/passwd",
    "runhall.example",
    "",
  ]) {
    expect(() => readOrigin(address)).toThrow("https://");
  }
});

it("waits longer after every failure, up to half a minute, and never the same everywhere", () => {
  expect([0, 1, 2, 3, 4, 5, 50].map((failures) => waitAfter(failures, 1))).toEqual([
    1000, 2000, 4000, 8000, 16_000, 30_000, 30_000,
  ]);
  expect(waitAfter(50, 0)).toBe(15_000);
});

/** Something on the way that answers each attempt in the same manner. */
async function answering(status: number, headers: Record<string, string> = {}) {
  let asked = 0;
  const server = createServer((_, response) => {
    asked += 1;
    response.writeHead(status, headers).end("Sign in to this network");
  });
  server.on("upgrade", (_, socket) => {
    asked += 1;
    // The runner ends its side at once.
    socket.on("error", () => undefined);
    const lines = Object.entries(headers).map(([name, value]) => `${name}: ${value}\r\n`);
    socket.end(`HTTP/1.1 ${status} No\r\n${lines.join("")}content-length: 0\r\n\r\n`);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => {
    server.close();
  });
  const { port } = z.object({ port: z.number() }).parse(server.address());
  return { origin: "http://127.0.0.1:" + port, asked: () => asked };
}

it.each([401, 403, 404, 426, 502])(
  "tries again after a %i that is not from Runhall",
  async (status) => {
    const { origin, asked } = await answering(status);
    const off = new AbortController();
    const end = stayConnected({ origin, key: "a key" }, "a version", {
      say: vi.fn(),
      signal: off.signal,
      turns: noTurns(),
    });
    await vi.waitFor(() => {
      expect(asked()).toBeGreaterThan(1);
    }, 5000);
    off.abort();
    expect(await end).toBeNull();
  },
);

it("ends when Runhall says that the device is gone", async () => {
  const { origin } = await answering(401, { [DEVICE_HEADER]: "gone" });
  const { signal } = new AbortController();
  const end = stayConnected({ origin, key: "a key" }, "a version", {
    say: vi.fn(),
    signal,
    turns: noTurns(),
  });
  expect(await end).toEqual({ kind: "gone" });
});
