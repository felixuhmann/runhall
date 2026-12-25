# TypeScript agents, user-created bots and shared runs

Research snapshot, 24 December 2026, with a [prototype comparison](agents.md#prototype-comparison) from the next day. The founder then chose [our own loop](../meetings/2026-12-25/decisions.md#agent-runtime) over both runtimes. Nothing is installed in the product yet. “PyDurable” most likely refers to [Pi Durable](https://pi.dev/durable). Its first-party documentation specifically covers multiplayer agents running in JavaScript.

## Recommendation for discussion

Superseded on 25 December 2026 by [our own loop](../meetings/2026-12-25/decisions.md#agent-runtime). Kept as the reasoning before the prototype.

Try **Mastra first for generating and running editable agent definitions**. Put **Pi Durable first in a separate test of shared, interruptible sessions**. Use one runtime in the first product. Duplicating memory, orchestration, event streams and retries would make it hard to know which system owns a job.

Keep company knowledge and the portable description of an agent under the application’s control. A model conversation is only one source of company history. A bot is a channel identity attached to an agent, so a change of channel need not create a second brain or agent.

## What each candidate buys us

### Mastra

[Stored agents](https://mastra.ai/reference/client-js/agents) can be created, updated and deleted at runtime. They refer to registered tools, workflows and scorers by key. [The editor](https://mastra.ai/reference/editor/mastra-editor) supports database-backed overrides and [versioning](https://mastra.ai/reference/editor/versioning). [Workflows can suspend and resume](https://mastra.ai/docs/workflows/suspend-and-resume), and [MCP support](https://mastra.ai/docs/mcp/overview) fits the connector direction. [Server deployment](https://mastra.ai/docs/deployment/mastra-server) is compatible with a self-hosted direction.

This is the most direct route from plain-language job description to an editable, stored definition. We still own the end-user editing experience, the identity that acts, ordered events for concurrent viewers and correct behavior after an ambiguous provider response. Verify how much can be embedded behind Hono without operating another public server. [Mastra’s license split](https://github.com/mastra-ai/mastra#license) places core under Apache-2.0 and directories named ee under commercial terms. Keep the community distribution independent of those modules. Do not assume the hosted Agent Builder is freely redistributable.

### Pi Durable

The [harness](https://docs.earendil.com/pi/latest/durable) checkpoints conversations, model turns and tool tasks. The [announcement](https://earendil.com/posts/pi-durable) describes memory, SQLite and JSONL stores, a storage contract, a single owning process per store and extensions. The [multiplayer sample](https://github.com/earendil-works/pi-durable-cloudflare) shows several clients joining one session. The [package manifest](https://github.com/earendil-works/pi/blob/main/packages/durable/package.json) lists MIT and Node 22.19 or later.

This is the strongest candidate if live shared control and surviving process interruption dominate. Its docs explicitly call the API experimental. A Node self-host can avoid a Cloudflare dependency. Test storage ownership, backup and failover before assuming a horizontally scaled PostgreSQL deployment. Budget for our own declarative agent registry, builder, scheduling and access model. A persisted tool task does not by itself deduplicate an external email.

### Other credible choices

- [Vercel AI SDK](https://ai-sdk.dev/docs/agents/building-agents) offers ToolLoopAgent and [OpenAI-compatible providers](https://ai-sdk.dev/providers/openai-compatible-providers/custom-providers). It is a useful minimal baseline if the main need is tool selection and streaming. We would own recovery, shared runs, versions, schedules and the builder.
- [LangGraph JS](https://docs.langchain.com/oss/javascript/langgraph/durable-execution) offers checkpointing and replay for explicit graphs. A good fit when branching workflows and resumability dominate. Side effects still need deliberate boundaries and idempotency. Freeform creation needs a translation from a job description into supported graph primitives.
- [OpenAI Agents SDK for JS](https://openai.github.io/openai-agents-js/) offers tools, handoffs and tracing. Evaluate custom-provider behavior and disable or configure external traces for independent hosting. It does not confer subscription rights.
- [Cloudflare Agents](https://developers.cloudflare.com/agents/agent-class/) provides stateful instances and [client synchronization](https://developers.cloudflare.com/agents/examples/manage-and-sync-state/). Interesting for a managed option, less attractive as a required runtime for arbitrary self-hosted servers.
- [Temporal](https://docs.temporal.io/develop/typescript) is a workflow engine to consider if long-running business processes outgrow the chosen framework. It adds a service to operate and does not provide the agent authoring experience.

## What users would configure

“Every morning, read new transcripts shared in this workspace, record decisions and create tasks for our teammates.” The generated draft should expose a name, owner, objective, schedule and timezone, source account, eligible meetings, tools, model, skills, output types, completion conditions and optional exceptions. A user can edit those fields, inspect an example result and activate the draft. The meeting task owner still chooses whether an execution agent takes over.

Keep provider credentials separate from the definition. A shared definition refers to a named capability. Activation binds it to a particular company connection. Version the instructions and bindings that influenced each run. Keep receipts, costs and resulting facts linked to their originating evidence.

## Same evaluation for every contender

After requirements approval, compare the same jobs on one self-hosted machine and the same model. Use two browsers and one known transcript. Measure setup steps, retained state, cost, recovery time and which functionality required custom code.

1. Create a meeting agent without redeploying. Change its schedule while the old version runs. Check which version wrote each result.
2. Join one session from two clients. Send near-simultaneous steering messages, disconnect and resume. Check one ordered history with no missing or duplicate events.
3. Interrupt a tool after the destination accepted a write. Reopen the session. Verify one effect or an explicit uncertain state.
4. Replace the model endpoint and repeat with a server missing structured outputs. Verify an actionable failure or a documented fallback.
5. Export the agent and restore on an independent server. Check that the company can continue without an account at the framework vendor.

Choose based on the most important failures and operating burden. The public documentation alone cannot establish reliability.

## Failure modes to compare before choosing

[Mastra server adapters](https://mastra.ai/docs/server/server-adapters) and [PostgreSQL storage](https://mastra.ai/reference/storage/postgresql) warrant testing with the existing Hono boundary. [Durable agents](https://mastra.ai/docs/harness/durable-agents) require persistent state and crash recovery configuration. [PubSub](https://mastra.ai/docs/server/pubsub) can support reconnection and replay of retained events. Keep a durable, actor-attributed session history for viewers who return after the stream retention period. Test simultaneous instructions and membership loss during a reconnect.

[Scheduled workflow delivery](https://mastra.ai/docs/workflows/scheduled-workflows) is best effort. A worker can claim an occurrence before the start event is published, and later occurrences may run even if one is missed. Record the expected occurrence in its original time zone. Compare expected starts with actual runs and provider receipts before retrying. Reconcile a timed-out send with the destination using its original reference.

If durable scheduling dominates, compare [DBOS workflows](https://docs.dbos.dev/typescript/tutorials/workflow-tutorial) and [scheduled workflows](https://docs.dbos.dev/typescript/tutorials/scheduled-workflows). Stable workflow IDs can collapse repeated starts. A step can run more than once, so an external write still needs a stable identifier and a way to check the outcome. Evaluate the extra operational cost before adopting a second execution layer. DBOS, LangGraph and Temporal have not been installed or benchmarked.

## Prototype comparison

25 December 2026. A throwaway prototype ran Mastra, Pi Durable and a small loop of our own on the Vercel AI SDK through the same job. **It recommended the small loop, and the founder [chose it](../meetings/2026-12-25/decisions.md#agent-runtime).** The prototype code is not in this repository.

**The question it answers.** Runhall owns the thread, its owners, questions, agent versions, the tool gateway and receipts. Claude Code and Codex on a paired Mac bring their own agent loop and work behind that same record. A runtime could only fill the third place, the hosted worker that runs shared threads, schedules and Ask on the workspace’s key.

**The job.** A schedule fires twice. The agent reads restricted pages, uses two tools over MCP and asks two questions. Both processes restart while it waits. Owners change, two people answer at once, one loses a page and another leaves the workspace. Two messages arrive during a tool call and an email is sent. Processes are killed at random moments throughout.

| 60 jobs and 148 kills each, after fixes                | Small loop | Pi Durable | Mastra   |
| ------------------------------------------------------ | ---------- | ---------- | -------- |
| Lost, repeated or reordered messages and answers       | 0          | 0          | 0        |
| Emails sent twice                                      | 0          | 0          | 0        |
| Requests containing text the owners may no longer read | 0          | 0          | 0        |
| Real model, jobs scoring 8 of 8                        | 10 of 10   | 10 of 10   | 10 of 10 |
| Installed packages                                     | 48         | 108        | 166      |

All three reach the same result once our own code surrounds them. What separates them is the second copy of the conversation that a runtime keeps.

- **Mastra** replaced an accepted answer with an error, and moved a message so that the real model sent a second email. Left to its own crash recovery it repeated an outside write without saying so. Each has a workaround on our side.
- **Pi Durable** could not take over a session from a frozen worker until our storage driver checked the lease. It has no PostgreSQL store of its own and calls its API experimental.
- **Both** sent revoked text to the model again through stored reasoning.
- **The small loop** keeps no copy. It needed its own retry of a dropped stream, handling of invalid tool arguments and a step limit.

The leases, receipts, access checks and reconnection around the executor are the larger part of the work, and all three options need them.

**Corrections after checking both adapters against the current documentation.** All packages were the latest releases that day. Three things were wrong. Fixing the first two changed no result.

- Our Mastra adapter polled storage because the stream of a waiting run stays open. The [documented `closeOnSuspend` option](https://mastra.ai/reference/agents/durable-agent) does this. 42 of 42 jobs passed with it.
- Our Pi adapter used a retry setting that does not exist, so Pi ran with its default of three retries. 27 of 27 jobs passed after the fix.
- We said Pi’s compaction must stay off. Its [`beforeCompact` hook](https://github.com/earendil-works/pi/blob/main/packages/durable/README.md#compaction) can decline or supply a summary instead. We have not tested that.

### Tracing, metrics, signals and memory

Tracing and token counts ran in a second round of 12 jobs and 25 kills per option. Signals and memory were not tested in full. The job covered answers and messages waking a run, and the rest comes from the documentation.

| Need                                   | Small loop                                                                                         | Pi Durable                                                              | Mastra                                                                                                                                                   |
| -------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One trace per job across restarts      | Yes, with [AI SDK telemetry](https://ai-sdk.dev/docs/ai-sdk-core/telemetry) and our own tool spans | Yes, through an adapter we wrote for OpenTelemetry                      | Yes, with [Observability](https://mastra.ai/docs/observability/overview) and the most detail                                                             |
| No private text in traces              | Yes, with recording switched off                                                                   | None in our runs. Pi’s documentation says error messages can hold some. | Not after a crash. The hide settings do not reach a recovered run, and instructions are always included. A filter of ours removed both in 30 of 30 jobs. |
| Tokens per model call                  | Yes, except calls cut off by a kill                                                                | Same                                                                    | Same                                                                                                                                                     |
| Outside event resumes the right job    | Our record                                                                                         | Our record, delivered through Pi’s signals                              | Our record. Mastra’s own [Signals](https://mastra.ai/docs/signals/overview) work on its thread, which we do not use.                                     |
| Company memory with sources and access | Ours to build                                                                                      | Ours to build                                                           | Ours to build. [Mastra’s memory](https://mastra.ai/docs/memory/overview) belongs to a thread or a person and does not follow our page access.            |

A killed process never reports the end of the call it was making. This happened with all three. Write each attempt to our own tables before it starts, and treat traces as a diagnostic copy. [RUN-8](../requirements/automation.md#run-8-trace-a-test-and-inspect-past-runs) and [MODEL-2](../requirements/providers.md#model-2-account-for-usage) should read from those tables, which also cover Claude Code and Codex.

### What comparable projects run on

| Project                                                                                           | Agent loop                                                                                                                                                                   | Tracing and memory                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [OpenClaw](https://docs.openclaw.ai/agent-runtime-architecture)                                   | Its own. It embedded Pi until May 2026, then [moved that code into its repository](https://github.com/openclaw/openclaw/pull/85341). Codex can run behind the same sessions. | [OpenTelemetry plugin](https://docs.openclaw.ai/gateway/opentelemetry), [Markdown files](https://docs.openclaw.ai/concepts/memory)                                                               |
| [Hermes Agent](https://hermes-agent.nousresearch.com/docs/developer-guide/agent-loop)             | Its own                                                                                                                                                                      | [Hooks for tracing plugins](https://hermes-agent.nousresearch.com/docs/developer-guide/observer-hooks), [two small files](https://hermes-agent.nousresearch.com/docs/user-guide/features/memory) |
| [Onyx](https://github.com/onyx-dot-app/onyx/blob/main/backend/onyx/agents/README.md)              | Its own                                                                                                                                                                      | [Langfuse or Braintrust](https://docs.onyx.app/admins/advanced_configs/tracing)                                                                                                                  |
| [Dust](https://temporal.io/blog/how-dust-builds-agentic-ai-temporal)                              | Its own, on Temporal                                                                                                                                                         | Not checked                                                                                                                                                                                      |
| [Paperclip](https://github.com/paperclipai/paperclip/blob/master/doc/PRODUCT.md)                  | None. It starts Claude Code, Codex and others and records each run.                                                                                                          | Own run records with tokens and cost                                                                                                                                                             |
| [Trinity](https://github.com/Abilityai/trinity/blob/main/docs/user-docs/agents/agent-runtimes.md) | None. Claude Code, Codex, Gemini CLI or OpenCode in containers                                                                                                               | Own run records                                                                                                                                                                                  |
| [Agent Swarm](https://github.com/desplega-ai/agent-swarm/blob/main/runbooks/harness-providers.md) | None. Claude Code, Codex, Pi or OpenCode                                                                                                                                     | Not checked                                                                                                                                                                                      |
| [T3 Code](https://github.com/pingdotgg/t3code/blob/main/docs/internals/01_architecture.md)        | None. Codex, Claude Code and others behind its own event record                                                                                                              | Not checked                                                                                                                                                                                      |

None of these uses Mastra or Pi Durable for its main loop as far as their documentation shows. The common pattern is an own record with either an own loop or existing coding agents behind it.

The AI SDK also has an experimental [`HarnessAgent`](https://ai-sdk.dev/docs/ai-sdk-harnesses/overview) that runs Claude Code and Codex through one interface, though in a sandbox. Check it when we build the paired Mac.

**What it does not show.** Claude Code and Codex were read about and not run. One model on one host was used. Providers that require their reasoning to be sent back were not tested, and that is the main risk of the small loop. Several machines and heavy load were not tested. Reconsider Mastra if long branching workflows become the main need.

**Carry into Ask, whichever is chosen.**

1. Store with each model step the pages it relied on. Check them again before every model request, including any stored reasoning.
2. Return page references from tools and insert the text when the request is made.
3. Give every accepted message, answer and edit an ID chosen by the client.
4. Stop a worker as soon as it loses its lease. Never report that as a tool result.
5. Test where a message stands relative to tool results as well as other messages.

## How comparable products run agents

25 December 2026. Read from engineering posts and from the source of the open projects at that day’s commit. Nothing here was run. It led to the [agent runs](../architecture/agent-runs.md) design.

**Nobody we looked at treats an agent as one short request.** Fixed small limits were tried and removed.

| Product                                                                                                                        | How long it may work                                                                                                                                                                                                                                      | What keeps it alive                                      |
| ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| [Notion](https://www.notion.com/blog/notion-ai-more-for-less)                                                                  | More than 24 hours for one task, up from five minutes                                                                                                                                                                                                     | A separate service with a worker loop fed by a queue     |
| [Dust](https://dust.tt/blog/building-deep-dive-infrastructure-for-ai-agents-that-actually-go-deep)                             | Deep questions take 10 to 30 minutes or more with hundreds of tool calls. Its first limit of 8 tool calls was [too restrictive](https://anthropic.com/customers/dust). The [changelog](https://docs.dust.tt/docs/changelog) names 64 steps in August 2025 | Temporal                                                 |
| [Cursor cloud agents](https://cursor.com/blog/cloud-agent-lessons)                                                             | Days or weeks                                                                                                                                                                                                                                             | Its own workers first, then Temporal for reliability     |
| [Claude Managed Agents](https://anthropic.com/engineering/managed-agents)                                                      | Sessions outlive any process                                                                                                                                                                                                                              | An event record outside a loop that can restart anywhere |
| [Slack’s Speck](https://slack.engineering/speck-we-moved-the-agent-not-the-work)                                               | One workflow per turn                                                                                                                                                                                                                                     | A workflow engine, with the agent outside the sandbox    |
| [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/agent-loop)                                                       | No default limit on turns or cost                                                                                                                                                                                                                         | The host application                                     |
| [Onyx](https://github.com/onyx-dot-app/onyx/blob/main/backend/onyx/configs/chat_configs.py)                                    | 100 steps and one hour. The last step must answer                                                                                                                                                                                                         | Own run record with ownership that expires               |
| [OpenClaw](https://github.com/openclaw/openclaw/blob/main/docs/concepts/agent-loop.md)                                         | 48 hours per model attempt, plus limits on silence and repeated calls                                                                                                                                                                                     | Resumes interrupted sessions after a restart             |
| [Hermes Agent](https://github.com/NousResearch/hermes-agent/blob/main/hermes_cli/config_defaults.py)                           | Unlimited turns. Its source says limits “caused silent mid-task truncation”                                                                                                                                                                               | Stops on inactivity rather than total time               |
| [OpenHands](https://github.com/OpenHands/software-agent-sdk/blob/main/openhands-agent-server/openhands/agent_server/models.py) | 500 steps, optional budget and a check for being stuck                                                                                                                                                                                                    | Saved events                                             |

**Most runs are still short.** In Claude Code the median turn took about 45 seconds and the longest 0.1% [over 45 minutes](https://www.anthropic.com/research/measuring-agent-autonomy). A design has to be quick for the first and safe for the second.

**Hosted services often use a workflow engine. The self-hosted products we read do not.** No package manifest of Onyx, OpenClaw, LibreChat, Paperclip, Rowboat, Goose, OpenHands or Hermes Agent names Temporal, DBOS, Inngest, Restate, Hatchet, the Workflow SDK, pg-boss or Graphile Worker.

**What they share.**

1. The conversation is a record that outlives the process. The loop reads it and can restart anywhere.
2. Limits follow cost, silence and repetition. Step limits are high and end with an answer.
3. Older context is summarized and large results are kept outside it. [Glean](https://www.glean.com/blog/harness-context-manager) reached the context limit in about 5% of queries.
4. People can add a message or stop while the agent works. [OpenClaw](https://github.com/openclaw/openclaw/blob/main/docs/concepts/queue-steering.md) reads new messages between steps.
5. A stable beginning of the prompt keeps cost down. [Viktor](https://viktor.com/research/how-we-built-viktor-around-prompt-caching) reports 82% less for a thread of 40 steps.
6. Harder work moves into code and files in a sandbox. [Glean](https://www.glean.com/blog/enterprise-agent-harness), [Viktor](https://viktor.com/research/a-harness-for-agi) and [OpenAI’s workspace agents](https://openai.com/index/introducing-workspace-agents-in-chatgpt) do this. **Runhall has no story for it on hosted agents.**

**What this does not show.** Company posts describe their own successes. The PostgreSQL design survived our kill tests on one host. Load and several machines are untested.
