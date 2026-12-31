import type { McpSdkServerConfigWithInstance } from "@anthropic-ai/claude-agent-sdk";
import type { TurnBegin } from "@company/shared";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { ContentBlock } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { outputText } from "../history.ts";
import { pictureParts } from "../pictures.ts";
import type { HarnessTurn } from "../harness.ts";

/** What Claude Code puts before the names of the tools of Runhall. */
export const TOOL_PREFIX = "mcp__runhall__";
/** Characters of a result. Claude Code puts a longer one into a file, and allows no more than this. */
const LONGEST_RESULT = 500_000;
/** A command on the computer of an agent can take ten minutes. */
const LONGEST_CALL_MS = 15 * 60_000;

const objectSchema = z.looseObject({ type: z.literal("object") });

/**
 * The tools of Runhall for Claude Code. The call itself is in a step, which `known` waits for, so this
 * only brings back what Runhall says to it.
 */
export function runhallTools(
  tools: TurnBegin["tools"],
  known: (callId: string) => Promise<boolean>,
  result: HarnessTurn["result"],
): McpSdkServerConfigWithInstance {
  const instance = new McpServer(
    { name: "runhall", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  // The one above this takes other schemas than those that Runhall has.
  const { server } = instance;
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.map(({ name, description, inputSchema }) => ({
      name,
      description,
      inputSchema: objectSchema.parse(inputSchema),
      _meta: { "anthropic/maxResultSizeChars": LONGEST_RESULT },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params: { _meta: meta } }) => {
    const callId = z.string().parse(meta?.["claudecode/toolUseId"]);
    if (!(await known(callId))) {
      throw new Error("Runhall does not know this call");
    }
    const { output, picture } = await result(callId);
    return {
      content: [
        { type: "text", text: outputText(output) },
        ...pictureParts<ContentBlock>(picture ? [picture] : [], {
          text: (text) => ({ type: "text", text }),
          picture: (data) => ({ type: "image", data, mimeType: "image/jpeg" }),
        }),
      ],
    };
  });
  return { type: "sdk", name: "runhall", instance, timeout: LONGEST_CALL_MS };
}
