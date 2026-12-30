# What the research suggests

Updated 25 December 2026 · Synthesis of the linked research notes. The linked notes include the primary sources, assumptions and proposed tests. Product claims come from public materials. There have been no customer interviews, hands-on competitor trials, live integration tests or runtime benchmarks.

See [how T3 Code integrates Codex](t3-codex.md) for the app-server protocol, its two sign-in paths and the comparison with Claude Code.

See [how T3 Code runs Claude Code in its chat](t3-claude.md) for the local SDK adapter, sign-in, MCP configuration, decision inbox and subscription eligibility.

See [Conductor’s multiplayer chats and subscriptions](conductor.md) for the API trace, client code, OpenAI partnership and unresolved billing questions when a teammate steers a running agent.

See [sharing completed threads and moving between computers](thread-sharing.md) for the Codex, Claude Code, Gemini and T3 Code review.

See [what other agent products teach us](agent-products.md) for approvals, notes, connections and computers in the code of 16 projects.

See [the computer of an agent, measured](computer-measurements.md) for image size, wake time and memory on one Mac.

See [one workspace gateway for local harnesses](mcp-gateway.md) for the comparison with T3 Code and the proposed access model.

See [what small teams need from a CRM](crm.md) for forum threads, agency surveys and twelve products behind the plan of Sales.

See [how agent products handle schedules](schedules.md) for 33 agent products and seven workflow builders behind the plan of routines.

## The first thing to prove

**Can one teammate correct a company decision once and trust every affected agent to pick it up?**

Imagine a customer changes the launch date. Ana shares the relevant message in the project. Jay asks why the date changed. The brain cites the original decision and its replacement. Atlas updates the release plan. Cleo notices a customer email already went out and raises one question in the decision inbox about how to handle it. Another teammate can take over without asking Ana to reconstruct the history.

This is a proposed pilot scenario. The [prototype map](../PROTOTYPE.md) links to the separate screens for evidence, correction, shared work and delivery. A real pilot would have to prove those parts work together.

[Trinity](https://github.com/abilityai/trinity) already describes an open-source, self-hosted OS for AI-native companies. [Dust](https://www.dust.tt/) emphasizes multiplayer AI, and [Crewship](https://crewship.ai/) shows agent handoffs in a shared workspace. The strongest product hypothesis is that a team can change course faster, with fewer interruptions and fewer stale actions. That advantage remains unproven.

## Where the evidence leads

| Question                             | Recommendation to test                                                                                                                                           | Evidence and limits                                              |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Who has this problem?                | Recruit teams of up to 20 that already delegate work across people and agents. Include agencies where a founder sells and someone else delivers.                 | [Audience, agencies, competitors, Opsis and Luminary](market.md) |
| What makes the brain useful?         | Preserve original passages, effective dates, corrections, owners and open promises. Start with a short cited brief and retrieve additional evidence on demand.   | [Memory and retrieval](memory.md)                                |
| What becomes company knowledge?      | Share work created here and deliberate contributions. Connecting an account imports nothing. Following future replies is a separate choice.                      | [Workspace boundaries, MCP and task ownership](workspace.md)     |
| What belongs in the inbox?           | Flag results worth reading. Share requests among thread owners. The first valid answer clears the question for everyone.                                         | [Attention and keyboard interaction](attention.md)               |
| Which TypeScript runtime?            | Evaluate Mastra first for editable agents. Compare Pi Durable on two simultaneous users, interruption and recovery. Check skipped schedules and uncertain sends. | [Runtime options and failure cases](agents.md)                   |
| Can we run locally and in the cloud? | Use eligible personal plans on a paired device and workspace API billing for shared runs. Verify which organization credits apply.                               | [Hermes, T3, Orca, Pi and provider terms](providers.md)          |
| How do meetings enter the brain?     | Record in the browser or macOS app, or supply a transcript. Delete audio on success. Run the meeting agent on the saved text.                                    | [Transcription and integrations](integrations.md)                |
| Can agents improve their skills?     | Try proposed edits on held-out examples with simulated tools. Track verified outcomes, version every change and retain rollback.                                 | [Skill evaluation and promotion](skills.md)                      |
| What can we sell?                    | Charge for operating an isolated workspace, updates, monitoring and recovery. Test willingness to pay with a costed offer. Keep data portable.                   | [Hosting, identity and recovery](operations.md)                  |
| What should we call it?              | Runhall remains a working title. Test Kinweft aloud if the matching .com is essential. Confirm registrar price and legal clearance before deciding.              | [Naming and registry evidence](naming.md)                        |
| How will we know it helps?           | Compare ten real questions and a cross-person handoff against each pilot’s current tools. Track accuracy, time, interruptions, cost and duplicate effects.       | [Recruitment and pilot protocol](validation.md)                  |

## New interface research

Linear separates [Projects](https://linear.app/docs/projects) and [project overviews](https://linear.app/docs/project-overview) from issue layouts. Its [board](https://linear.app/docs/board-layout) groups issues by status or project, and [display options](https://linear.app/docs/display-options) and [filters](https://linear.app/docs/filters) narrow the same work in different layouts. For Runhall, test whether a project lead can find the customer, latest update and next milestone from Projects, then use Issues to compare open work across projects without duplicating tickets.

[Automation editors and record tables](automation-design.md) compares n8n, Make, Zapier, Attio and HubSpot. It explains the workflow canvas, sample runs, run history, company and contact records, and deal stages.

## What would change the recommendation?

- If teams get equally good answers and handoffs with existing search and task tools, reconsider the breadth of the OS.
- If the brain answers correctly but an active agent still acts on an old date, prioritize how changes reach running work.
- If the autonomous agent completes the work but the inbox fills with low-value updates, measure false alarms and missed signals together.
- If teams want self-hosting but decline managed operation at a sustainable price, revisit the business model before expanding the feature set.

The [product direction](../DIRECTION.md) records the current proposals. The [catalog](../CATALOG.md) keeps the stories in draft until review.
