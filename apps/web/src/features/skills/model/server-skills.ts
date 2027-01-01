import type { McpServer } from "@company/shared";

/** The skills that MCP servers offer through a connected account, and what went wrong with others. */
export function skillsOf(servers: Array<McpServer>) {
  const accounts = servers.flatMap((server) =>
    server.accounts.map((account) => ({
      ...account,
      from: `${server.name} · ${account.label}`,
      agentId: server.agent?.id ?? null,
    })),
  );
  return {
    skills: accounts.flatMap(({ skills, revision, from, agentId }) =>
      skills.map(({ name, description, requires }) => ({
        id: revision + name,
        name,
        description,
        requires,
        from,
        agentId,
      })),
    ),
    problems: accounts.flatMap(({ revision, from, skillProblem }) =>
      skillProblem ? [{ id: revision, from, problem: skillProblem }] : [],
    ),
  };
}

export type ServerSkill = ReturnType<typeof skillsOf>["skills"][number];
export type ServerProblem = ReturnType<typeof skillsOf>["problems"][number];
