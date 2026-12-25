# Product discovery · 24 December 2026

Source is the founder’s written brief and follow-up answers in this conversation. This is a decision record, not a verbatim transcript. The [redacted notes](notes.md) capture the changes of direction. Story links run both ways. The founder established the direction below. All detailed acceptance tests, phase labels and thresholds remain proposals.

## TEAM

The founder changed the deployment model to multi-tenancy. One account can create and join multiple workspaces with different teams and keep private work separate. Each workspace must be fully isolated, including retrieval, agent activity and integrations. The proposed private workspace has a single owner and no invitations.

The founder requested company and teammate management in the prototype. Invitation recovery, role boundaries, ownership transfer and offboarding are proposed interpretations.

Build for any AI-native team of up to about 20. Agencies are a research example. Only workspace activity is company knowledge. Connecting an account imports nothing. Private user information must stay outside the shared company database. Finer read permissions within the workspace can come later. [Workspace stories](../../requirements/team.md)

## MEM

Explore workspace knowledge through a graph alongside chat. Replace the source directory with linked records. [Graph story](../../requirements/company-brain.md#mem-15-explore-the-knowledge-graph)

Each issue is itself a record in the company brain. People and agents should be able to retrieve its current state, discussion and sources directly.

The founder requested a conversational search box that runs an agent query, with follow-up questions in context.

First priority is exceptionally good retrieval for agents and humans across workspace conversations, decisions, reasons and processes. A model should find what matters without someone assembling its context again. [Memory stories](../../requirements/company-brain.md)

## MEET

Show meetings in a table. Keep the primary action visible and put secondary operations in three-dot menus across the app. [Meeting list](../../requirements/meetings.md#meet-10-browse-meetings-in-a-table)

The founder requested recording from an issue and a meeting view that transcribes speech live. The prototype uses an explicit microphone start, pause and resume, and a transcript saved back to the issue. The [December 25 review](../2026-12-25/decisions.md#meet) settles audio retention and the approach to computer sound. Provider selection remains open.

Keep existing notes, transcripts and uploads available. Automatically extract internal action items by participant. The human decides whether to delegate each promise. No guest follow-up, call bot or native call integration now. [Meeting stories](../../requirements/meetings.md)

## DEC

Agents surface anything they judge worth the user’s attention, including opportunities, warnings and completed work. The everyday homepage is a list of prepared decisions and notices inspired by [Opsis](https://opsis.app/). Allow steering and fast execution. The founder specified Tab. Browser focus behavior and shortcut activation remain open. [Inbox stories](../../requirements/inbox.md)

## AGENT

The [December 25 review](../2026-12-25/decisions.md#agent) changes the default audience for new local threads.

Snoozing a shared thread is global across its participants. The proposed wake rules adapt T3 Code to multiplayer work. [Thread organization](../../requirements/agents.md#agent-9-organize-shared-threads)

A new agent belongs to the company. Every member can see the live main thread and participate. People can start a separate thread from a message. The default audience is the company. Only me starts a private thread. The design keeps private content and activity out of shared memory. The owner remains responsible for configuration and connections. There is no separate Shared work panel or handoff queue.

The founder requested individual agent chats, a three-dot menu for editing the current agent, and multiplayer sessions in the prototype.

Let users describe a new agent’s job in natural language and edit the generated configuration. Support building bots and working together with agents. Research Mastra and Pi Durable before committing to a runtime. [Agent stories](../../requirements/agents.md)

## RUN

The founder suggested exploring a node graph for automations. The design proposes an editor with step settings, branches, test data, version publishing and run history. [Automation research](../../research/automation-design.md)

An activated or delegated agent should do the work autonomously by default, including writes. Optional guardrails are a company choice. Creating a task for a person is independent of dispatching it. Use [Luminary](https://meetluminary.ai/) as a reference for recurring loops. [Run stories](../../requirements/automation.md)

## LINK

Explore a single workspace MCP gateway for outside harnesses and shared tools. The [research note](../../research/mcp-gateway.md) describes the proposal. [Gateway story](../../requirements/integrations.md#link-8-connect-a-local-harness-to-the-workspace-gateway)

Prioritize Gmail, Google Calendar and GitHub. Offer generic user-configured MCP servers. Wispr is an example a user could connect independently. There is no native Wispr integration or required notetaker. Scope each Workspace service separately and defer integrations that join calls. Connect tools to agents and consider exposing the brain through MCP. [Integration stories](../../requirements/integrations.md)

## SKILL

Support existing skills and investigate improvement from outcomes. Evaluation and promotion design remain open. [Skill stories](../../requirements/skills.md)

## WORK

An explicit agent mention in an issue comment starts a linked session. Remove redundant memory metadata from the issue sidebar. [Mention story](../../requirements/work.md#work-5-delegate-with-an-agent-mention)

Open a board card directly as an issue, following Linear and GitHub Issues. The inbox has a separate purpose. It holds choices and notices that deserve attention. The proposed board and list show the same issues as company search. Keep a calendar per function under consideration. [Work stories](../../requirements/work.md)

## BIZ

CRM and Sales each have a direct navigation entry and a table. Related evidence lives inside individual records. Other presets are available from automation templates. Connections moves next to Settings.

Offer preset business functions including CRM, sales, marketing and strategy. Support, delivery, finance and onboarding are research proposals. [Preset stories](../../requirements/business.md)

## MODEL

The [December 25 review](../2026-12-25/decisions.md#model) supersedes the independent billing choice below.

Choose an environment when creating a thread. Keep tools at workspace level. Drop the example run prompt and dedicated local inference setup. The general model endpoint and personal companion remain. [Thread environment](../../requirements/providers.md#model-9-choose-an-environment-for-a-thread)

The founder confirmed the local companion belongs in the initial release. Any company agent should be available on a member’s device for a request that person starts, subject to provider eligibility. The [proposed design](../../architecture/README.md#execution-environments) separates execution location from billing and keeps personal provider credentials on the appropriate device. The workspace can operate without a paired computer.

Apache-2.0. Self-host a multi-tenant web app or pay for managed hosting. Each workspace has independent provider settings, API credentials and usage. [Runtime and hosting stories](../../requirements/providers.md)

## QUAL

Excellent agent context is the goal. The proposed benchmarks are a way to challenge this claim. No benchmark was run or accepted. [Quality stories](../../requirements/quality.md)

## Next review

- Founder — choose the first demo scenario and review the open choices in [product direction](../../DIRECTION.md).
- Product and engineering — revise criteria in place with stable IDs, link a new dated decision record and promote only agreed stories.
- Implementation remains on hold. The founder requested an interactive FigCraft design for discussion. It does not authorize implementation, publishing, domain purchase or issue creation.
