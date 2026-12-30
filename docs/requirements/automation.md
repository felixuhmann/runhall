# Autonomous work and loops

```mermaid
flowchart LR
  P[Person asks an agent, or fills in the form] --> R[Routine]
  S[Idea of an agent] -->|Add| R
  R -->|A time, or something happens| B[Run in a thread]
  B --> C[Uses skills and tools]
  C --> D[Verify result]
  D -->|Nothing to say| H[Only the history shows it]
  D -->|Needs input| Q[Request in the thread]
  Q --> F[All thread owners]
  F -->|Choice made| C
  D -->|Worth reading| N[Notify owners without waiting]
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

## RUN-7 See and change routines

Draft · Next · [Source](../meetings/2026-12-30/decisions.md#run)

As an operator, I want to see all routines in one place and change one without editing code.

1. The list shows the agent, the times or signals, the next run, the last outcome and the state of each routine. What needs attention is at the top.
2. I can change the instruction and the times in a form, and a sentence reads the times back. An agent can make the same change when I ask in a chat.
3. A run under way keeps the instruction it began with. The next run uses the new one.

## RUN-8 Look back at the runs of a routine

Draft · Next · [Source](../meetings/2026-12-30/decisions.md#run)

As whoever is responsible for a routine, I want to see what each run did so I know whether I can rely on it.

1. The history tells apart runs that work, wait for a person, are done, expired, failed, were missed, were skipped or were stopped. Each run that happened leads to its thread.
2. Run now does the real work at once and leaves the times as they are. The history says that a person started it.
3. A routine that failed or missed a time says so in the list and once in the inbox, with the reason.
