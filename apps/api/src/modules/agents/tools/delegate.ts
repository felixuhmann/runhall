import { bringFiles } from "../../files/computer-files.service.ts";
import { assignments } from "../../runs/hand-over.schemas.ts";
import { handOver } from "../../runs/hand-over.service.ts";
import { writes } from "../../tools/tool.ts";

export const delegate = writes({
  setting: {
    title: "Hand work to agents",
    about: "Gives parts of its work to other agents or to copies of itself.",
  },
  agentIds: ({ tasks }) => tasks.map(({ agentId }) => agentId ?? null),
  bring: (context, { tasks }) =>
    bringFiles(
      context,
      tasks.map(({ files }) => files),
    ),
  card: async (call, input) => {
    const { agentId: by } = call;
    const { tasks: wanted } = input;
    const usable = await call.records.agents.usable();
    const agents = new Map(usable.map((it) => [it.id, it.name]));
    const missing = wanted.flatMap(({ agentId }) =>
      agentId === undefined || agents.has(agentId) ? [] : [agentId],
    );
    if (missing.length > 0) {
      return `You cannot use agent ${missing.join(", ")}. Nothing was changed.`;
    }
    return {
      title: wanted.length === 1 ? "Hand over a task" : `Hand over ${wanted.length} tasks`,
      content: {
        kind: "fields",
        fields: wanted.map(({ agentId, title, task, files }) => ({
          name: `${title} · ${
            agentId === undefined || agentId === by
              ? "a copy of itself"
              : (agents.get(agentId) ?? agentId)
          }`,
          value:
            files.length === 0 ? task : `${task}\n\nFiles from its computer:\n${files.join("\n")}`,
        })),
      },
      run: () => handOver(call, input, usable),
    };
  },
  description:
    "Hand over independent parts of a larger job, or ask an agent whose job fits. Omit agentId for a copy of yourself. Do a single part yourself unless asked to hand it over. Each task gets its own thread and sees none of this conversation. Give the goal, facts, IDs and what you want back. The agent cannot open your computer, so list the files it needs in files, up to 10 of 25 MB each. A path starts in this thread's folder, like a command. Files that it attaches come back with its result. Send all tasks together. Finish your own part, say what you handed over and end your answer. The results come to you together. Do not check on them or send them again.",
  input: assignments,
  run: async (call, input) => handOver(call, input, await call.records.agents.usable()),
});
