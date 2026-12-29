# An operating system for a small team running a company of agents

**Company OS is a working title.** An open-source, self-hostable web app for AI-native companies of roughly 1–20 people per team. The first design examples focus on startups and agencies of five to ten people adopting their first shared tools. Both self-hosted and managed installations support multiple independent workspaces.

## One account, separate workspaces

A person can own a company, join another team and keep a workspace to themselves on the same installation. The workspace is the tenant. Each has a separate brain, inbox, board, recordings, agents, tools, schedules and billing. The account switcher is personal. A company cannot see which other workspaces its people belong to.

Select the workspace name above the sidebar to switch or create another. All workspaces are alike. To work alone, invite nobody. An **Only me** thread remains tied to the workspace it was started in.

Switching changes the current view. An agent already running for one company continues there, with its original tools and destination. Nothing follows the user into the next workspace. See the [isolation requirements](requirements/team.md#team-11-keep-workspaces-isolated) and [architecture proposal](architecture/README.md#workspace-isolation).

Tool connections go through the [MCP gateway](requirements/integrations.md#link-9-keep-personal-connections-private). A private agent uses the accounts of the person using it. A public agent uses its own account in both **Shared** and **Only me**, inheriting the [workspace default](requirements/integrations.md#link-11-set-default-connections-for-shared-work) only when it has none. Cleo sends from the sales mailbox whether Mira starts a draft or Jay answers it. A disconnected account fails the step. Connecting an account imports nothing. Company memory consists of workspace work and deliberate contributions.

The brain is the first capability to get right. The inbox is the first screen people see. Agents use the same history to carry out delegated work and recurring jobs.

## Choose where agents run

The initial desktop client is the [full web app in Electron for macOS](requirements/providers.md#model-10-use-the-full-workspace-on-macos). Windows desktop can follow later. A member can choose their own [connected computer](architecture/README.md#turns-on-a-device) in the model picker of an **Only me** thread, subject to provider eligibility. A paired computer uses its owner’s eligible subscription. What the agent [hands over](architecture/README.md#hand-offs-on-a-device) there stays on it. While it is away the thread [waits for it](architecture/README.md#when-the-device-is-away), or its person moves it to a model of the company. The company server and Runhall Cloud use the workspace API. Company schedules and team activity run independently on workspace infrastructure. See [execution environments](architecture/README.md#execution-environments).

On a paired Mac, Runhall chat drives [Codex App Server](research/t3-codex.md) or [Claude Code through its TypeScript Agent SDK](research/t3-claude.md). Both use the same workspace gateway and private inbox. Connecting an external harness alone does not pair the device for execution.

A thread can inherit its agent’s execution environment or choose another. Snoozing a shared thread affects every participant while the agent continues working. The desktop app manages Codex, Claude Code and Gemini integrations. The [gateway proposal](research/mcp-gateway.md) gives them one way to reach workspace tools and operate the app.

## Company brain and projects

The brain opens on a Markdown home page. Meetings and Issues are the first links. Edit a page to organize the sidebar or explore the graph. To ask a question, write to an agent. Page and agent restrictions are available from day one. A new project automatically receives an editable home page that can link to existing pages. Deleted pages stay in Trash for 30 days.

Projects and Issues are separate sidebar destinations, and both are [built](architecture/README.md#projects). Open Projects to compare leads, health, milestones and target dates, and At risk to see what needs attention. An objective is a goal that several projects serve. A project has an overview, its own issue list, resources and recent updates. Customer records and meetings link to the original records. A project can have a [customer](architecture/README.md#customers), who is also that of its issues. Internal projects work without one, and an issue in them can have its own, such as a bug that a customer reports.

## Issues belong to the company brain

An issue has at most one project. A person is responsible for it, and an agent can work on it beside them. In Issues, group work by status, project or customer. [Issues](architecture/README.md#issues) with a list, a board, filters, [saved views](architecture/README.md#saved-views) for everyone, comments, sub-issues, relations and agents that work on them are built, as the [plan](architecture/work.md) says. The board and list keep the same grouping and filter when you switch layouts. Open an issue from a board card, a list row or a citation and you land on the same page. Its status tells you where the work stands. Its discussion, dependencies and linked sources explain why. For example, an agent can cite the comment on BIL-42 explaining that staging passed and production verification is still pending. A separate inbox choice about the release date can remain open even after the fix ships.

Use the graph to follow relationships between issues, projects, people and meetings. To delegate from an issue, choose an agent or mention it in a comment. Its thread stays linked beside the issue, and its result comes back as a comment.

## Record a discussion where the work lives

New meeting starts recording in Notetaker and matches an issue after saving. Starting from an issue keeps that link. Follow the live transcript, pause capture when needed and save the discussion back to the issue. A teammate can later ask what was agreed and open the words behind the answer. For a remote meeting, add computer audio in a supported browser or the macOS app. [Capture research](research/integrations.md#can-a-website-hear-a-remote-meeting) explains the browser picker and fallback.

Delete raw audio after successful transcription. Retryable failures may retain audio for up to 24 hours. The meeting transcription agent analyzes the saved transcript independently. Internal commitments stay with the participant until they choose to delegate. The exact action format remains open.

## Work together in the agent’s thread

A public agent belongs to the company. Its main thread defaults to **Shared** with workspace billing and company tools. An agent restriction can narrow the audience. A member can start an **Only me** thread for private work. Personal subscriptions always require this mode. Private conversations stay out of shared activity and search.

Start with `@` in an agent’s chat. Pick a person in a shared thread to leave a note or an agent to ask for a hand-off. [Each task](architecture/README.md#agents-work-together) opens beside the chat. The person can add context, continue a pause or stop one branch of the work. The agent brings the answers together. Tasks from an **Only me** thread stay **Only me**.

After the run stops, [Share with workspace](requirements/providers.md#model-11-share-a-finished-private-conversation) publishes a reviewed copy. Teammates can continue with company resources. The original conversation, later private messages and provider session stay private. [Research on sharing and host transfers](research/thread-sharing.md) explains why.

Sales opens directly to [deals](architecture/README.md#deals), on a board or in a table, with [companies and contacts](architecture/README.md#customers) beside them, each company with its projects and open issues, and [what was said last](architecture/README.md#activity-of-sales). Each deal has [follow-ups](architecture/README.md#follow-ups), which are issues, and Sales lists them by day with the deals that have none. Mention an agent on a deal, and it works on it and answers there. A won deal becomes a project, and [renewals](architecture/README.md#won-lost-and-renewals) lists what ends soon. A [CSV file](architecture/README.md#import-export-and-merging) brings in what a team has elsewhere, and two companies or contacts that are the same become one. [Reports](architecture/README.md#reports) counts what was won and lost and why, and a list of deals can be kept as a [saved view](architecture/README.md#saved-views). All of [Sales](architecture/sales.md) is built. An agent can do there whatever a person can. The workflow editor lives under Automations, alongside templates and run history. Connections sits next to Settings. See the [design research](research/automation-design.md) and [prototype routes](PROTOTYPE.md).

## The inbox follows thread ownership

A person who starts a thread owns it initially. A recurring automation starts threads for its designated owner. In a shared thread, teammates can assign themselves as co-owners. Each sees the same questions in their inbox. The first valid answer in chat or the inbox clears the question for everyone. Agents can also flag a result worth reading without asking for input.

All open and future requests follow [thread ownership](requirements/agents.md#agent-10-transfer-responsibility-for-a-thread). Reassign a shared thread even during a cloud run. Private threads cannot be reassigned. The run’s payer, provider session, agent configuration and tool accounts stay separate.

## A cross-feature example

Focus on the oldest unanswered decision, with the remaining queue collapsed. The prepared action, source thread, edit suggestion and keyboard shortcuts are available together. Choose a model beside the device in chat. Start a meeting from Notetaker, configure skills under Connections and manage people in Teammates.

A week after a launch discussion, someone asks an agent, “Why are we waiting, and what can I take off Mira’s plate?”

The answer should connect a customer’s email shared with the project, a release decision and an open GitHub issue. It should distinguish an old target from the current date, link to the sentence where Mira took responsibility and identify who can change the plan. If the rationale was never recorded, the agent should say so.

Mira already has the task. She can keep it or send her agent. Once delegated, the agent works independently, records what happened and updates the same company history. If the project now needs a choice between delaying the launch and cutting scope, that choice appears on the homepage with the supporting evidence and work prepared.

That single example tests the whole idea. Does a new teammate or agent understand the position without asking someone to retell the story? Can it act without creating extra work?

## How autonomy works

| Event                                               | Default behavior                                                     | What reaches a person                        |
| --------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------- |
| A participant makes a promise                       | Create one internal task for that person                             | Their action list and an option to delegate  |
| A configured meeting agent runs                     | Retrieve linked workspace notes, update memory and create tasks once | Gaps and unresolved ownership                |
| An owner delegates a task                           | Let the agent use its connected tools and follow the outcome         | A request in the thread when input is needed |
| A scheduled sales agent finds an eligible follow-up | Carry out its configured job, including sending                      | A receipt and any question for thread owners |
| Two commitments conflict                            | Explain the conflict and prepare alternatives                        | One decision for the right person            |
| A company enables a review rule                     | Pause only the matching action                                       | A clearly labeled review                     |

## Requirements review

The [catalog](CATALOG.md) covers the entire prototype. Use the [story map](PROTOTYPE.md) to compare examples with acceptance criteria and [non-functional requirements](NON_FUNCTIONAL.md) to assess quality. The [review record](meetings/2026-12-25/decisions.md#requirements-review) separates confirmed decisions from proposals. No pilot subset is selected.

## Proposed answers for review

Use the [interactive prototype and story map](PROTOTYPE.md) to challenge these proposals. Runhall is a working name. The shared worker runs [our own loop](meetings/2026-12-25/decisions.md#agent-runtime). Benchmark targets and detailed release scope remain open.

1. **Workspace evidence.** Share one selected excerpt by default. Following future replies is a distinct, revocable action on that thread. Confirm how quoted text and attachments are handled in a pilot. [Workspace boundaries](research/workspace.md)
2. **Agent context.** Start each job with a short, cited brief and let the agent retrieve more. Test 1,000, 2,000 and 4,000 tokens against query-only retrieval on identical work. [Memory evaluation](research/memory.md)
3. **Attention.** Route questions from agent threads to their owners. Group updates by request and measure missed important events as well as interruptions. [Inbox research](research/attention.md)
4. **Procedures.** Name an owner and effective source for each rule. Agents can propose changes and test skills on held-out examples. A one-off exception remains an example. Test whether automatic promotion improves future work. [Skills](research/skills.md)
5. **Task ownership.** Each commitment records the responsible person, due date and intended outcome. GitHub supplies issue and merge state. A delivery promise can also require evidence of deployment and a customer response. [Integration boundaries](research/workspace.md)
6. **Portability.** Export permitted evidence, references, decisions, receipts, versioned skills and agents. Reconnect credentials on the new installation. Verify a clean restore and expiry enforcement before promising migration. [Operations](research/operations.md)
7. **Proof of value.** Ask pilot teams for ten questions and a cross-person handoff. Compare correct cited answers, time, interruptions, cost and mistakes against their current tools. Use the prototype to test comprehension first. [Pilot design](research/validation.md)

## Discovery material

[Research brief and index](research/README.md)

- [Reference products, adjacent competitors and small-team needs](research/market.md)
- [Memory design and retrieval evaluation](research/memory.md)
- [TypeScript agents, bots and durable sessions](research/agents.md)
- [Provider subscriptions and operating costs](research/providers.md)
- [Meeting ingestion, transcription and connectors](research/integrations.md)
- [Name shortlist and domain checks](research/naming.md)
- [Technical direction and boundaries](architecture/README.md)
- [Founder decisions and change history](meetings/2026-12-24/decisions.md)
