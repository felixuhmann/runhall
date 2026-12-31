import { expect, it } from "vite-plus/test";
import { aliasOf, searchTools } from "./connected-tools.rules.ts";

it("keeps qualified names distinct and safe for a model", () => {
  const raw = ["send.message", "send_message", "read_step", "a".repeat(256), "a".repeat(255) + "b"];
  const names = ["one", "two"].flatMap((server) => raw.map((name) => aliasOf(server, name)));
  expect(new Set(names).size).toBe(10);
  for (const name of names) {
    expect(name).toMatch(/^mcp_[\w-]{1,60}$/u);
  }
});

it("finds the exact action, including its whole input, and pages ties in a stable order", () => {
  const tools = Array.from({ length: 21 }, (_, i) => ({
    server: i === 0 ? "Notes" : "Mail",
    name: "sendMessage" + i,
    alias: "action_" + i,
    description: "Deliver a letter",
    inputSchema: { description: "a".repeat(4000), required: ["subject"] },
  }));
  const query = { query: "send letter", server: "mail" };
  const first = searchTools(tools, query);
  expect(first).toMatchObject({ total: 20, next: 8 });
  expect(first.tools).toHaveLength(8);
  expect(searchTools(tools.toReversed(), query)).toEqual(first);
  expect(searchTools(tools, { ...query, from: 16 }).tools).toHaveLength(4);
  expect(searchTools(tools, { query: "action_19" }).tools[0]).toMatchObject({
    name: "action_19",
    inputSchema: tools[19]?.inputSchema,
  });
});
