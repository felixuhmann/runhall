# Agent runs

```mermaid
flowchart LR
    B[Browser] -->|question, message, Stop| A[API]
    A -->|saves| DB[(Runs and events in PostgreSQL)]
    DB -->|next run| W[Worker, one or more]:::new
    W -->|each finished step| DB
    W <--> M[Model]
    W <--> T[Tools, as the person who asked]
    DB -->|live events| A
    A -->|stream| B
    classDef new stroke-width:3px,stroke-dasharray:6 4
```

**Change.** An agent works in a separate worker, for as long as the job needs. The database holds every finished step, so a crash, a deploy or a closed browser never loses the work. [Ask](ask.md) is the first user. Shared threads, schedules and company agents use the same runs later.

**Proposed, 25 December 2026. Nothing here is built.** It replaces the first Ask design, which ran inside an API request with 8 model requests or 2 minutes. Those numbers had no evidence behind them. The [research](../research/agents.md#how-comparable-products-run-agents) shows what others do.

## One run, with a crash in the middle

```mermaid
sequenceDiagram
    actor P as Person
    participant A as API
    participant D as Database
    participant W as Worker 1
    participant X as Worker 2
    P->>A: Question
    A->>D: Save question and run together
    W->>D: Take the run
    loop Until the model is finished
        W->>W: Model request, then its tools
        W->>D: Save the step and renew the claim
        D-->>P: Live events through the API
    end
    Note over W: Crashes during step 14
    X->>D: Claim has expired, take the run
    X->>D: Load steps 1 to 13
    X->>X: Repeat only step 14
    P->>A: “Only look at 2026”
    A->>D: Save message
    X->>D: Read it before the next step
    X->>D: Save the answer
```

A claim carries a number that rises each time a run changes hands. The database refuses a write with an old number, so a frozen worker cannot come back and overwrite the new one. A deploy hands runs over the same way, without waiting for the claim to expire.

## States

```mermaid
stateDiagram-v2
    [*] --> Queued
    Queued --> Running: worker takes it
    Running --> Queued: worker lost or deployed
    Running --> Complete: model finished
    Running --> Stopped: person pressed Stop
    Running --> Paused: limit, loop or provider down
    Paused --> Queued: Continue
    Complete --> [*]
    Stopped --> [*]
```

Paused always says why and keeps everything done so far.

## What ends a run

There is **no time limit**. All values are settings. The defaults come from projects that run agents today.

| Guard                   | Default                                                     | What happens                                               | Taken from                      |
| ----------------------- | ----------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------- |
| Workspace token budget  | Off. The owner sets a monthly amount                        | Finish the step, write what is known, then Paused          | Notion, OpenHands               |
| Model goes silent       | 2 minutes without data, 5 for a private address             | Retry the step with growing waits, then Paused             | OpenClaw                        |
| Same tool call repeated | Tell the model at the 3rd identical call, pause at the 20th | Paused with the repeated call shown                        | OpenClaw                        |
| Runaway protection      | 500 steps                                                   | Last step answers without tools, then Paused with Continue | OpenHands, last step as in Onyx |

## Long work

- **Context fills up.** At 85% of the model’s window, older steps are replaced by a summary for the model. People still see every step. If the provider reports that a request is too long, summarize and retry once.
- **Large results.** Tools return a part and say how to read the next one.
- **Prompt caching.** Instructions and tools stay the same during a run and history is only added to. Every step sends the whole conversation again, so this decides most of the cost.
- **Several tools at once.** Tool calls in one step run in parallel.

## What is stored

```mermaid
erDiagram
    THREAD ||--o{ RUN : has
    RUN ||--o{ EVENT : "adds in order"
    RUN {
        text status
        text reason
        int claim
        timestamp claimed_until
        int tokens
    }
    EVENT {
        int position
        text kind
        json content
    }
```

An event is a message, a finished model step, a tool result, a summary or a change of status. Events are added and never edited. Live text arrives in small events that are removed once the step is saved. The browser reconnects with the last position it saw.

## Why PostgreSQL and not Temporal

| Option                                                                  | For                                                                               | Against here                                                                                                                      |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Our run table** (recommended)                                         | One record, one access rule, nothing extra to host. Survived 148 kills in 60 jobs | We own retries and hand-over. Cursor began with its own workers and later left them                                               |
| [Temporal](https://docs.temporal.io/self-hosted-guide/small-deployment) | Proven at Cursor and Dust                                                         | Another server and two databases for every self-hoster, and upgrades one version at a time                                        |
| [DBOS](https://docs.dbos.dev/production/workflow-recovery)              | A library on PostgreSQL                                                           | Second copy of the conversation outside our access rules. Recovery on another machine needs its Conductor service or our own code |
| [Workflow SDK](https://workflow-sdk.dev/worlds/postgres-production)     | Made for the AI SDK                                                               | Second copy too. Its PostgreSQL version calls itself a reference implementation and leaves its queue route without authentication |

The worker’s one operation is “do the next step of this run from what is saved”. Temporal could call that same operation, so moving later does not change the loop or the data. **Move when** runs get lost or stuck in production, or one installation needs many worker machines.

## Later, on the same runs

| Next                        | How it fits                                                                                               |
| --------------------------- | --------------------------------------------------------------------------------------------------------- |
| Questions and approvals     | A run waits without a worker until someone answers                                                        |
| Schedules and webhooks      | They add a run                                                                                            |
| Helpers working in parallel | A run starts child runs and receives their results                                                        |
| Outside writes              | Save the intent before sending and check the destination after a crash                                    |
| Files and code              | A sandbox is a tool the worker calls. It never holds keys. **No story covers this for hosted agents yet** |
| Paired Mac                  | Claude Code and Codex add events to the same thread                                                       |
