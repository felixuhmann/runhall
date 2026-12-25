# Autonomous work and loops

```mermaid
flowchart LR
  W[Workflow editor] --> T[Test with sample input]
  T --> P[Publish version]
  P --> A[Signal or schedule]
  A --> B[Load objective and context]
  B --> C[Execute skills]
  C --> D[Verify result]
  D -->|Resolved| E[Update memory]
  D -->|Needs input| R[Request in agent thread]
  R --> F[All thread owners]
  F -->|Choice made| B
  E -->|Worth reading| N[Notify owners without waiting]
```

## RUN-1 Act by default

Draft · First · [Source](../meetings/2026-12-24/decisions.md#run)

As a founder, I want agents to perform connected work end to end so I need intervene only when a choice is mine.

1. An activated workflow with a clear goal and connected capabilities executes reads and writes without an approval step.
2. A routine send or issue creation yields a receipt and zero inbox approvals.
3. Every connected tool runs through the MCP gateway. If the selected connection becomes unavailable, fail the dependent step and show the owner how to reconnect. Never substitute another account.
4. A workflow needing input opens a request in the relevant agent thread. Only dependent work waits. A reply resumes that step once, preserving the original run and its completed effects.

## RUN-2 Run on a cadence

Draft · Next · [Source](../meetings/2026-12-25/decisions.md#run)

As an operations lead, I want a schedule for each business function so work continues between meetings.

1. A weekday 09:00 schedule in Europe/Vienna follows local time across a clock change.
2. One scheduled occurrence delivered twice creates one run.
3. Pausing stops future occurrences, and resuming shows the next run time.
4. A schedule is bound to an execution environment. An eligible personal schedule runs only for its owner and waits if the computer is offline. Team schedules run on a workspace worker. Changing the device never moves a run already in progress.
5. Designate an eligible owner for a recurring automation. When it starts a new thread, that person is its initial owner and receives requests and flagged results. A later occurrence in an existing thread preserves its current owners. Replaying a trigger never resets them.
6. Shared schedules use the workspace model provider and the [same company connections](integrations.md#link-10-choose-a-connection-for-each-agent-tool) as shared chat. The designated owner receives alerts. Their device, mailbox and personal plan are never used. Missing credentials fail the affected step. Personal schedules stay private.

## RUN-3 React to signals

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#run)

As a sales agent, I want a reply or changed issue to resume the right job so follow-up is timely.

1. Two replies in a thread explicitly followed by this workflow update its waiting objective. A one-off shared message does not subscribe the workflow.
2. A connector echo of the agent’s own write does not start a recursive loop.
3. An event that arrives out of order cannot reopen a superseded step. A meeting action stays with its owner until explicit delegation.

## RUN-4 Delegate a goal

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#run)

As a team lead, I want specialists to share one brief so work can happen in parallel.

1. A launch creates research, engineering and copy work under one objective.
2. Each result cites the same brief revision and identifies its author.
3. Failure of one branch leaves completed results intact and resumes only unfinished steps.

## RUN-5 Check the real outcome

Draft · First · [Source](../meetings/2026-12-24/decisions.md#run)

As an operator, I want execution evidence so I know whether an action worked.

1. A provider timeout after acceptance goes to unknown until checked against the destination.
2. One completed external effect produces one receipt even after restart.
3. A sent email and a positive customer reply are tracked as separate outcomes.

## RUN-6 Choose exceptions

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#run)

As an administrator, I want optional rules for selected actions so teams can set their own autonomy.

1. No approval rule exists on a fresh workflow.
2. Enabling a review rule for one action pauses only matching executions and shows the reason.
3. Removing the rule affects future runs and does not silently dispatch a previously paused item.

## RUN-7 Edit a workflow on a canvas

Draft · Next · [Source](../meetings/2026-12-25/decisions.md#run)

As an operator, I want to follow a workflow from trigger to outcome and change a step without editing code.

1. The workflow list shows each trigger, execution device, last run and status. Filter by device and select the target in the editor or creation form. Opening a workflow shows connected steps with named branches. Templates are available separately.
2. Selecting a step opens its inputs and behavior. I can insert a condition between steps and change the trigger time.
3. I can discard edits or publish a draft. The current published version stays active during editing, and existing runs retain their version.

## RUN-8 Trace a test and inspect past runs

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#run)

As a workflow author, I want to understand which path a test takes and compare it with prior runs.

1. A test uses sample input and simulated writes. The selected path is highlighted and the output identifies the matching conditions and proposed action.
2. A skipped contact shows why no message would be sent. A missing eligibility field follows the explicit fallback.
3. Run history is separate from the editor. It distinguishes tests from live runs and links to the recorded outcome, failure or recovery.
