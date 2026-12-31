# Agent runs

```mermaid
flowchart LR
    B[Browser] -->|question, message, Stop| A[API]
    A -->|saves| DB[(Runs and events in PostgreSQL)]
    DB -->|next run| W[Worker, one or more]:::new
    W -->|each finished step| DB
    W <--> M[Model]
    W <--> T[Tools, as the thread reader]
    DB -->|live events| A
    A -->|stream| B
    classDef new stroke-width:3px,stroke-dasharray:6 4
```

**Change.** An agent works in a separate worker, for as long as the job needs. The database holds every finished step, so a crash, a deploy or a closed browser never loses the work. [Ask](ask.md) was the first user and has [gone away](clearer-workspace.md#without-ask). Public and private agents use the same runs, including their task threads.

**Approved for [Ask](ask.md) on 25 December 2026 and built.** [Questions on a worker](README.md#questions-on-a-worker), [long questions](README.md#long-questions) and [conversations](README.md#conversations) describe how it works. Agents run code on [a computer of their own](agents.md#the-computer), which replaced the [sandbox](agent-runs.md#files-and-code) proposed here. The other later parts are proposals. This design replaces the first Ask design, which ran inside an API request with 8 model requests or 2 minutes. Those numbers had no evidence behind them. The [research](../research/agents.md#how-comparable-products-run-agents) shows what others do.

## Handing over work

```mermaid
sequenceDiagram
    participant A as Caller
    participant D as PostgreSQL
    participant B as Task
    A->>D: Save step with calls under the claim
    A->>D: For each call, commit effect and receipt
    D->>B: Start thread on the same request
    A->>D: Finish own answer
    B->>D: Commit result position and delivery job
    D->>A: Lock caller and check every sibling
    A->>D: Mark delivered and append results together
```

**Adding a tool.** Put a `reads` or `writes` entry in its file under `tools/` of its area, `apps/api/src/modules/<area>`. Each entry gives its description, input schema and `run` function. Add `offered` only when it depends on the run whether the tool is there. A reading tool gets `inRecords` for its transaction. Name a new family once in `apps/api/src/app/agent-tools.ts`, which also says its rule for new agents and whether it needs a computer. The worker checks `offered` when listing tools and again when carrying out a call. A saved write has the step and call ID. The worker parses it before choosing the lock. A task the agent stops is marked reported together with the receipt. The delivery job still checks the remaining siblings.

**Lock order.** Everyone takes locks in this order and skips what they do not need: workspace, threads of an issue, extra usage, thread, agent, rule, routine, then page, note or skill, then place. An issue and the counter of issues come last, in this order, and so does a company or a deal.

| Lock                | Alone                                                                                                                                                                           | Shared                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Workspace           | Stop, removals, roles, labels, access to agents or pages, parents and relations of issues, projects, objectives, updates, all in Sales except who follows it, Trash by an agent | Everything else that writes, also calls and deliveries  |
| Threads of an issue | A person who gives work to an agent on the issue                                                                                                                                | Nobody                                                  |
| Extra usage         | A message or **Continue**, a turn that begins on a device, a pause, and a device that reports extra usage. One lock for a thread and all tasks below it                         | Nobody                                                  |
| Thread              | Whoever adds to a thread or decides on its cards                                                                                                                                | Nobody                                                  |
| Agent               | Saving or restoring its name and version, also by itself                                                                                                                        | A call that names the agent, until its receipt is saved |
| Rule                | Choosing a rule, allowing more than once, Ask again                                                                                                                             | Every call of the agent, until its receipt is saved     |
| Routine             | Starting, changing or deleting it. The clock skips one that is locked, takes the thread where it answers before it, and the workspace alone when a run that waits makes room    | Nobody                                                  |
| Page                | Saving it, or a page below it                                                                                                                                                   | Nobody                                                  |
| Note                | Changing or clearing it, before the stored events                                                                                                                               | Nobody                                                  |
| Skill               | Saving, restoring, sharing or archiving it                                                                                                                                      | Nobody                                                  |
| Place               | Waking, snoozing or settling a thread                                                                                                                                           | Nobody                                                  |
| Issue               | Changing or deleting it, adding a sub-issue, comments, following and reading                                                                                                    | Nobody                                                  |
| Counter             | Creating an issue, until it is saved                                                                                                                                            | Nobody                                                  |
| Company, deal       | Naming an agent on it, or writing about it, with the workspace alone                                                                                                            | Nobody                                                  |

The workspace, the threads of an issue, extra usage, the agent, the rule, the note and the counter of issues are transaction advisory locks. Whoever comes later queues behind a waiting writer. Whoever waits for a row can be overtaken, which made new issues fail when 20 people created them at once. The workspace and an agent that is saved also lock their row, for foreign keys that touch it directly. A thread locks its first and latest run. Whoever needs several threads takes them in the order of their IDs: a call that writes into another thread, and **Continue** on a row. A call that saves the agent itself takes that lock before the one on its rule. A skill, a routine and an issue lock their row. A run takes no such lock, because it keeps the version it began with and versions never change. Switching a skill on or off for one agent saves the agent, so it takes the lock of the agent and not that of the skill. Installing several skills takes their names in alphabetical order. The place of a thread is the row of the `conversation`. A card or a pause in a task wakes the threads above it without the lock on their runs, from the lowest to the highest, so this lock comes last. A task can do that while it holds an issue, so nobody locks the place of a thread before an issue. A person who gives work to agents first takes the lock on the threads of the issue, because a thread that does not exist yet has no row to lock. Under it they find the threads, lock their runs in the order of their IDs, then the agents and then the issue, and read it again. The worker never takes this lock, so an agent that comments does not wait for people who write to it. On a deal or a company nobody takes turns on the threads, because everything in Sales that writes has the workspace alone. There too, the threads come first, then the agents, and the deal or the company last. **Continue** on a row and **Try again** lock all runs that they continue before they wake the first thread. Without the lock on extra usage, a task could pause for it just after **Try again**, and nobody would go on with it. Two calls take a lock out of order. `organize_thread` for another thread locks that thread after the rule. It has the workspace for itself, so nobody else holds anything. Answering a task takes the workspace exclusively too, then locks the caller and the task in that order. A model is never asked and nothing is downloaded while one of these is held.

**Continue on a row.** The server checks access to the caller and follows its waiting tasks as each thread's reader, without a lock. Then it locks those that are paused and looks again. Under these locks, the same function as Continue in the thread checks the model, the connection and both budgets before recording a message or queueing work. A refusal rolls the transaction back. A missing model needs a person, and so does a [plan that does not work](README.md#hand-offs-on-a-device). The row opens the paused thread when the person can reach it, otherwise it says who can help.

**One transaction per write.** The registry gives the model reading tools that run inside the step and write tools that only describe a call. Before the next step the worker reads calls without receipts from the last saved step. It takes a shared workspace lock, then locks the first and latest runs of the thread. A call that writes into another thread locks both, in the order of their IDs. Stop takes an exclusive workspace lock from the start, even when an agent calls it. It checks the claim again, performs one write and appends its `result`. A replacement worker skips finished calls. A job ID separates a new Continue from a late retry of the previous job. The model sees each receipt beside its call, ahead of intervening messages. Stop fills any missing receipt with a cancellation. A summary replaces calls together with their answers.

**One transaction per delivery.** A run change goes through `transition`, which settles its task under the same lock. Each change of task state commits with a job on the separate `threads` queue. The job enters as the caller, takes a shared workspace lock, locks the caller and groups unreported tasks by calling run. While calls remain, the last receipt will ask again. While a sibling works, its last change will ask again. Otherwise it marks finished tasks reported and appends one `results` with their answers, the names and reasons of waiting siblings and what these ask. The chat shows **Results came back** at that point, with every task and why the others still wait. Another delivery sees only what remains. An active run sees the event before it can finish, a paused one on Continue, and an ended one gets a new run for the original request and person, even after a later question. A task stays active until its own children have reported and it has used the answers.

**A question of a task wakes its caller once.** When nothing of a group works any more and a task has an open question that names nobody, the delivery brings that too, also when no task has finished. Then the chat says **A question came back**. The questions that an earlier `results` of the thread already had wake nobody again, so a repeated delivery costs no model request. The caller answers through `tasks`, under the exclusive lock that Stop takes, because the call changes another thread. People decide under the shared one, so the first answer counts and the other hears that it came too late. The task goes on as after the answer of a person, with one difference: the answer counts as a hand-off instead of beginning the count again. Over the limit, the task pauses with it. The caller hears nothing of approvals and of questions for a person by name, also after that person has left, and cannot decide them. It also neither hears nor answers what a task asks that it can no longer open, that [someone else pays for](README.md#hand-offs-on-a-device), or what the agent of an earlier task asks after its result came back. The card then stays with the people. A task further down asks the agent right above it.

**Limits follow the request.** The queue runs up to five task jobs per request across workers. A hand-off adds one, a return takes the highest count and a person writing or continuing resets it. Eight hand-offs run. The ninth opens a paused task with the next agent’s name. The budgets of the provider and of the person apply to every model request.

## Asking a person

```mermaid
stateDiagram-v2
    [*] --> Open: the call gets “waiting” as its result
    Open --> Answered: someone answers
    Open --> Declined: someone declines
    Open --> Allowed: someone allows
    Open --> Closed: Stop on a task, or a message instead of an answer
    Allowed --> Handled: the worker runs it once, or Stop comes first
    Answered --> [*]
    Declined --> [*]
    Closed --> [*]
    Handled --> [*]
```

**A waiting call is a finished call.** Its `result` event says that a person has to decide and names the card. So every call of a step has a result, the history stays valid for the model, and the run ends like any other. The agent answers messages while the card stays open.

**A decision is one transaction.** It locks the run of the thread, changes the card only while it is open and appends `decided`. The second person finds the card decided and sees by whom. A run under way reads the event before it can finish, a paused one goes on, and an ended one gets a new run that begins with the event. The first run of a task’s caller waits as it does for any open task.

**Notes name the call.** A step can call the same tool twice, so the waiting result, the summary and each decision say “call 2 in step 3”. A step keeps the position of the newest event it had seen. That tells whether the model knew about a decision when it made a call.

**An allowed call runs before the next model request.** The worker takes the input from the card, never from the model. For a change inside Runhall, the effect, the result on the card and a `made` event commit together under the claim of the run. No model or budget is needed for it.

| What happens                                | What is kept                                                                                       |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Crash before the card is saved              | The call has no result yet. The next worker makes the card, with the same call ID                  |
| Crash after the decision, before the call   | The card is allowed without a result. The next worker runs it                                      |
| Crash during a change inside Runhall        | Its transaction is gone. The next worker runs it from the start                                    |
| Crash after the call                        | The card has a result. Nothing runs again                                                          |
| Decision while the run writes its answer    | The run stays open for another step, or runs the call before it pauses                             |
| Stop after the decision, before the call    | The call never runs. The card and the model say so                                                 |
| Stop on a task                              | Its open cards close, also when its last run had ended                                             |
| Stop on an ordinary thread                  | Its cards stay open. They belong to the thread and not to the run                                  |
| A message to the agent                      | Open questions close. Approvals stay                                                               |
| A summary while a card is open              | A note after the summary names what still waits, because the summary replaced the call             |
| The same call again while its card is open  | No second card. The call gets the same waiting result                                              |
| A decision while the model writes that call | The model could not know, so the decision counts for this call too. Nothing runs and no card opens |
| The tool is switched off before the call    | Nothing is changed, and the card and the model say why                                             |
| The tool is switched off during the call    | Off waits until the call is saved, and holds for every one after it                                |
| A yes while the next request is prepared    | The call runs first, so the request already has its result                                         |
| The call would do something else by now     | Runhall compares it with the card. Nothing is changed, and the model may ask anew                  |

**Calls that leave Runhall** use `outside`. Prepare with the thread unlocked. Immediately before sending, await `markSent(detail, check)` and send only if it returns true. The optional check sees the locked call. Only public details belong in the event. Stop, a lost claim or a changed rule can still prevent the send. The transaction commits `sent` before the network request.

The first answer wins under the thread lock, even if Stop came meanwhile. A direct call gets a `result`. An approved one already has a waiting result, so its answer goes on the card and in `made`. If a worker takes over after `sent` and finds no answer, it records the outcome as unknown. It never sends again, even if the previous worker died just before the request left. A tool that `repeats` is the exception. Its call is made again and learns what the last worker had noted as sent, so the tool itself sees to it that nothing happens twice, as [commands on a computer](README.md#computers-of-agents) do.

## Thinking on a person’s own computer

In an Only me thread, a [turn on a device](README.md#turns-on-a-device) can take the place of the model requests. The worker still saves every step and runs every call.

| What happens                                        | What is kept                                                                                  |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| The connection breaks                               | The turn goes on. What was not confirmed is sent again                                        |
| The API with the connection crashes                 | The same, over another API                                                                    |
| The runner crashes or starts again                  | Its turn is lost. The worker reads what came before and begins another from the saved steps   |
| The worker crashes                                  | Its turn is over. The next worker begins another, and a call with a result does not run again |
| The worker crashes before the device hears a result | The result is saved, so the next turn has it from the start                                   |
| The device is away for a minute                     | The run waits [without a worker](README.md#when-the-device-is-away) until the device reports  |
| The plan refuses, and then the worker crashes       | The next worker reads the refusal and pauses. It asks for nothing more, also not for a task   |
| The worker dies while it has the run locked         | What the device said waits, and is confirmed once the lock is gone                            |
| Stop, or another worker takes the run               | The runner stops the coding tool. A step that comes later is refused                          |
| A person writes during a turn                       | The call under way ends. The next request begins another turn with its result and the message |
| The worker crashes while an agent looks back        | The next worker begins it again, unless it had saved its lesson or something new came         |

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
        W->>D: Save the step
        D-->>P: Live events through the API
    end
    Note over W: Crashes during step 14
    X->>D: Queue noticed the lost worker, take the run
    X->>D: Load steps 1 to 13
    X->>X: Repeat only step 14
    P->>A: “Only look at 2026”
    A->>D: Save message
    X->>D: Read it before the next step
    X->>D: Save the answer
```

A claim carries a number that rises each time a run changes hands. A step with an old number is not saved, so a frozen worker cannot come back and overwrite the new one. A deploy hands runs over the same way, without waiting for the queue to notice.

## States

```mermaid
stateDiagram-v2
    [*] --> Queued
    Queued --> Running: worker takes it
    Running --> Queued: worker lost or deployed, or its device is away
    Running --> Complete: model finished
    Running --> Stopped: person pressed Stop
    Running --> Paused: limit, loop or provider down
    Paused --> Queued: Continue
    Complete --> [*]
    Stopped --> [*]
```

Paused always says why and keeps everything done so far. A run whose device is away is queued without a job, until the [device reports](README.md#when-the-device-is-away).

## What ends a run

There is **no time limit**. The owner sets the budgets of providers, and the owner and admins those of people. The other values are in [limits.ts](../../apps/api/src/modules/runs/limits.rules.ts) and come from projects that run agents today.

| Guard                   | Default                                                                                            | What happens                                               | Taken from                      |
| ----------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------- |
| Budget of a provider    | Off. The owner sets a monthly amount, in money if all its models report it and in tokens otherwise | Finish the step, then Paused, with the provider’s name     | Notion, OpenHands               |
| Budget of a person      | Off. The owner or an admin sets a weekly amount, in money or tokens                                | Finish the step, then Paused, with the person’s name       | The founder                     |
| Model goes silent       | 2 minutes without data, 5 for a private address                                                    | Retry the step with growing waits, then Paused             | OpenClaw                        |
| Same tool call repeated | Tell the model at the 3rd identical call, pause at the 20th                                        | Paused with the repeated call shown                        | OpenClaw                        |
| Runaway protection      | 500 steps                                                                                          | Last step answers without tools, then Paused with Continue | OpenHands, last step as in Onyx |

## Long work

- **Context fills up.** At 85% of the model’s window, older steps are replaced by a summary for the model. The trace keeps the originals, and the model can look up an earlier step with a tool. If the provider reports that a request is too long, summarize and try once more. Most of this is Vercel’s code, not ours. The [AI SDK helpers](https://ai-sdk.dev/docs/ai-sdk-core/compaction) estimate the size of a history and split it. The summary prompt is copied with its license from [Vercel’s own agent harness](https://github.com/vercel/ai/blob/main/packages/harness-ai-sdk/src/ai-sdk-compaction.ts), which does not export it. We connect the two, count what the endpoint reported and save the result.
- **Large results.** Tools return a part and say how to read the next one.
- **Prompt caching.** Instructions and tools stay the same during a run, up to the clock of the person at the very end of the instructions, and history is only added to. When a step works for someone else than the one before, only the clock and the history after it are read anew. Every step sends the whole conversation again, so this decides most of the cost.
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
        json draft "the reply being written"
    }
    EVENT {
        int position
        text kind
        json content
    }
```

An event is a message, a finished model step, a tool result, a summary or a change of status. Events are added and never edited, except that [clearing a note](README.md#pages-and-notes-of-agents) takes its words out. Live text is kept on the run and cleared once the step is saved. The browser reconnects with the last position it saw.

### The full trace stays

A summary changes what the model sees and never what is stored. Reasoning does too: a step’s reasoning and signatures go back only to the run, endpoint and model that wrote them. Each step records its endpoint and model, instructions version, tokens, reported cost, duration and claim. A summary is an event too, so its place in the order shows which steps were given it. That is enough to rebuild any request without saving the whole conversation again for every step.

The trace has the same readers as its conversation and is deleted with it. Nothing expires by default. An operator can set a retention period.

### Tokens and money

**Show money when the endpoint reports what it charged, otherwise tokens.** Never calculate it from a price list.

| Endpoint                                                            | Reports the charge                                       | Checked                                                                         |
| ------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------- |
| [OpenRouter](https://openrouter.ai/docs/use-cases/usage-accounting) | `usage.cost` with every response, streamed ones included | Yes, two real requests through the AI SDK, where it arrives as `usage.raw.cost` |
| [LiteLLM proxy](https://docs.litellm.ai/docs/completion/usage)      | Same field in streamed responses                         | Documentation only                                                              |
| Others                                                              | Tokens only, unless they send the same field             | No                                                                              |

Calculating would be wrong. OpenRouter picks a provider for each request, and one of the two test requests cost about seven times what the model’s listed price gives. Its charge is in credits, which are US dollars. With a workspace’s own provider key, `usage.cost` leaves out the provider’s bill, so add `upstream_inference_cost` when `is_byok` is set.

A request cut off by a crash reports nothing. Its run shows “at least” before the amount, and the lost amount is missing in both budgets too. So is that of an answer whose worker lost the run before it could save it. A failed request that reports its charge counts, also from such a worker.

The transaction that saves a step also adds what it used to the row in `model_usage` for this day, person, agent, provider and model. A crash before it loses the amount, and a crash after it cannot count it twice. The row comes last in the transaction, because other threads of the same person and agent wait for it.

## Who hands out the work

A queue must give each run to one worker, notice a dead worker and try again. **pg-boss does that. Our tables stay the record.** A job holds only the IDs of the workspace, the person and the run, so no page text or conversation leaves our access rules.

| Option                                                                  | For                                                                                                                                                                                                                        | Against here                                                                                                                      |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **[pg-boss](https://pgboss.io/)** (chosen)                              | A library on the PostgreSQL we already run. Heartbeats, retries, schedules and one active job per conversation. A job can be [saved in the same Prisma transaction](https://pgboss.io/api/adapters#prisma) as the question | The API and each worker open connections of their own                                                                             |
| Our own queue                                                           | Survived 148 kills in 60 jobs                                                                                                                                                                                              | We would maintain what pg-boss already does. Cursor began with its own workers and later left them                                |
| [Temporal](https://docs.temporal.io/self-hosted-guide/small-deployment) | Proven at Cursor and Dust                                                                                                                                                                                                  | Another server and two databases for every self-hoster, and upgrades one version at a time                                        |
| [DBOS](https://docs.dbos.dev/production/workflow-recovery)              | A library on PostgreSQL                                                                                                                                                                                                    | Second copy of the conversation outside our access rules. Recovery on another machine needs its Conductor service or our own code |
| [Workflow SDK](https://workflow-sdk.dev/worlds/postgres-production)     | Made for the AI SDK                                                                                                                                                                                                        | Second copy too. Its PostgreSQL version calls itself a reference implementation and leaves its queue route without authentication |

pg-boss does not know which steps are finished and cannot stop a frozen worker from writing to our tables. The saved events and the claim number do. A job lasts one day at most. After that it goes back to the queue and the run continues from its last finished step.

The worker’s one operation is “do the next step of this run from what is saved”. Temporal could call that same operation later without a change to the loop or the data. **Move when** runs get lost or stuck in production, or one installation needs many worker machines.

## Later, on the same runs

[Connected tools](README.md#tool-identity) keep the definitions and account revisions of their first step on the run. A later approval uses the original run’s snapshot. The gateway lists tools again before dispatch. The transaction that records `sent` checks the account revision and selected tool under the account lock. The call’s own result, protocol error or HTTP 4xx decides the outcome. A lost reply, HTTP 5xx or crash after the mark leaves the effect unknown. A blocked result means nothing was sent, even when Stop arrived just after the mark. Never repeat the call on recovery.

| Next                        | How it fits                                                            |
| --------------------------- | ---------------------------------------------------------------------- |
| Questions and approvals     | A run waits without a worker until someone answers                     |
| Schedules                   | Built as [routines](README.md#routines). They add a run                |
| Webhooks                    | They add a run                                                         |
| Helpers working in parallel | A run starts child runs and receives their results                     |
| Outside writes              | Save the intent before sending and check the destination after a crash |
| Files and code              | Built as [one computer for each agent](agents.md#the-computer)         |
| A person’s own computer     | Built, see [turns on a device](README.md#turns-on-a-device)            |

## Files and code

Agents that work on spreadsheets, write documents or run code do so on [one computer for each agent](agents.md#the-computer), which replaced the sandbox for each conversation first proposed here. The loop itself stays in the worker, which starts a computer only when a run needs one, so losing the computer does not lose the run. A [long command](README.md#computers-of-agents) gets an ID, and the next worker looks it up instead of starting it again. No keys are inside.

## Open

| Question                                                              | Proposed answer                                                                                                      | Settled by                                     |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Can every model continue from saved reasoning?                        | Save the provider’s whole reply, and send reasoning back only within its own run and model                           | Yes on one real model in PR 2. Others untested |
| How large is a model’s window? OpenRouter says, many endpoints do not | Read it from the endpoint, or let the owner enter it. Without it, summarize when the provider refuses the length     | PR 1 and 3                                     |
| What survives several summaries?                                      | All 10 early facts and the instructions, in three runs with 21 or 22 summaries each on one real model                | Measured in PR 3. Other models untested        |
| Does word search find enough?                                         | Yes for 30 questions on 20 invented pages, but it took many searches. [Search by meaning](README.md#search) is built | Measured in PR 4 and on 27 December            |
| How many runs fit on one server?                                      | Unknown                                                                                                              | Load test before release                       |
