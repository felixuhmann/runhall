import { z } from "zod";
import { startAnthropic } from "./anthropic.ts";
import { claudeHost } from "./claude.ts";

/**
 * Makes a home folder with Claude Code in it and stands in for its model until it is ended:
 * `node claude-home.ts <folder> <answers as JSON>`. Prints what the environment of a runner needs.
 */
const [home = "", script = "[]"] = process.argv.slice(2);
const answers = z
  .array(
    z.union([
      z.object({ text: z.string() }),
      z.object({ calls: z.array(z.tuple([z.string(), z.looseObject({})])) }),
    ]),
  )
  .parse(JSON.parse(script));
const api = await startAnthropic(() => answers.shift() ?? { text: "The script is over." });
const { programs, env } = await claudeHost(home, api.url);
process.stdout.write(
  JSON.stringify({
    PATH: [...programs, process.env.PATH].join(":"),
    ANTHROPIC_BASE_URL: api.url,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC,
  }),
);
