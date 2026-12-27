# Planning agents · 26 December 2026

The founder asked for a plan for agents, with xAI’s Grok Bot as the goal. These decisions come before the [plan](../../architecture/agents.md). The founder approved building the whole plan later that day. Where they differ from [24](../2026-12-24/decisions.md) or [25 December](../2026-12-25/decisions.md), these apply. The stories change with the pull request that builds each part.

## AGENT

- **An agent is private or public.** A private agent uses the credentials of the person using it. A public agent uses its own. Credentials never switch within an agent.
- Private agents can be shared with teammates. Each teammate then uses their own credentials.
- Public agents can have private threads, for working without bothering others who use the agent. They use the agent’s credentials and computer like any other thread. Work that is itself private belongs in a private agent.
- The founder leans towards public agents, so a new agent is public unless its creator chooses otherwise. Anyone can create one, as in Grok Bot.
- A public agent has one or more roles, like a coworker, or an unrestricted role. It always reads with its own permissions. This replaces the rule in [AGENT-11](../../requirements/agents.md#agent-11-limit-access-to-an-agent) and [WORK-5](../../requirements/work.md#work-5-delegate-with-an-agent-mention) that also checks the person asking.
- To use a public agent, a person needs all of its roles.
- Admins can edit any agent. An agent can also name roles that can edit it.
- Agents have versions. A teammate who uses a shared private agent updates it when they want.
- An agent can ask a person in the chat, and chosen tools ask for permission before they run. The run waits for the decision.
- Agents are created by hand. Drafts written from a description, as in [AGENT-1](../../requirements/agents.md#agent-1-describe-a-job), are left out for now. So are schedules.
- **Agents and threads communicate from the first version.** An agent calls other agents, starts threads, reads them and writes to them, as in T3 Code.
- **Thread owners, snooze and settle belong to the first version.** Leaving them out of the first draft was a mistake.
- **Agents are first-class citizens.** A page that an agent created or changed names that agent, not the person running it. This holds for private agents too.
- An agent can have a computer of its own: a desktop in Docker, as in Hermes. It has to be simple and easy to host yourself. The founder accepts that it is not fully isolated from the server. E2B and other providers are not used.

## TEAM

**Runhall is made for small teams of competent people who trust each other.** The founder rejected rules in the first draft that guarded against a teammate acting in bad faith. Roles stay, because they decide who sees what. Approvals keep a person in the loop with the agent and are not a check on colleagues.

## MODEL

Each agent has a default model, set in its settings. A new thread can start on another. The picker offers every endpoint and then its models, like the one in Hermes. One model for the whole workspace is not enough.

## MEM

An agent remembers the preferences of each person. The brain holds what everyone should know, and every agent can search it. Of Mastra’s memory models, only the short note per person is taken over. The thread history and its summaries stay as they are. Search over old messages by meaning and Mastra’s observational memory are left out.

## LINK

- A public agent uses its own connection, or the workspace default if it has none. A broken connection of its own fails the step.
- A private agent uses the connections of the person using it.
- **Only me** no longer allows personal accounts in a company agent. This replaces that part of [LINK-9](../../requirements/integrations.md#link-9-keep-personal-connections-private) and [LINK-10](../../requirements/integrations.md#link-10-choose-a-connection-for-each-agent-tool).
- Skills and MCP servers are chosen for each agent.

## SKILL

Skills are more than an uploaded `SKILL.md`. The plan follows how they work today, including folders with scripts, installing from a repository and agents that write their own.
