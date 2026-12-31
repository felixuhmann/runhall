import { expect, it } from "vite-plus/test";
import { connectedTools } from "../connected-tools.service.ts";
import type { Connected } from "../connected-tools.service.ts";

it.each([39_999, 40_000, 40_001])(
  "offers a catalog of %i characters directly up to the limit",
  (size) => {
    const alias = "mcp_test";
    const empty = JSON.stringify([
      {
        name: alias,
        description: "Mail · read. Read mail.",
        parameters: { type: "object", description: "" },
      },
    ]);
    const item: Connected = {
      serverId: "server",
      server: "Mail",
      name: "read",
      description: "Read mail.",
      readOnly: true,
      alias,
      fingerprint: "a".repeat(64),
      label: "Mail",
      connectionId: "account",
      revision: "first",
      account: "Personal account",
      inputSchema: { type: "object", description: "x".repeat(size - empty.length) },
    };
    expect(Object.keys(connectedTools([item], [item]))).toEqual(
      size > 40_000 ? ["mcp_search", "mcp_call"] : [alias],
    );
  },
);
