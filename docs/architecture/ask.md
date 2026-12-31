# MEM-13 · Ask the brain in conversation

**This is history.** Ask was built in December 2026 and [went away](clearer-workspace.md#without-ask) on 27 December 2026, because a private agent does the same. The parts below live on for every agent, and the [architecture](README.md#questions-on-a-worker) says how they work now.

```mermaid
flowchart LR
    Q[Ask on the brain page]:::new --> R[A run in the worker]:::new
    R <--> M[Model of the thread]:::new
    R <--> T[Search and read tools]:::new
    T --> P[(Pages the asker can read)]
    R --> A[Steps and answer stream in and are saved]:::new
    A -->|page link| O[Existing page screen]
    classDef new stroke-width:3px,stroke-dasharray:6 4
```

Dashed boxes were new. Solid ones existed and stayed the same.

**Change.** A member asks a question and gets an answer from the workspace’s pages, with links to the pages used. A quick question takes seconds. A hard one can read a hundred pages while the person does something else. Search, pages and who can read them stay unchanged.

**The founder approved building this on 25 December 2026. All four parts are built and described in [model connections](README.md#model-connections), [questions on a worker](README.md#questions-on-a-worker), [long questions](README.md#long-questions) and [conversations](README.md#conversations).** This page keeps the plan they were built from. It covers parts of [MEM-2](../requirements/company-brain.md#mem-2-ask-for-a-reason), [MEM-13](../requirements/company-brain.md#mem-13-ask-the-brain-in-conversation), [MODEL-1](../requirements/providers.md#model-1-bring-an-endpoint) and [MODEL-2](../requirements/providers.md#model-2-account-for-usage). Those stories stay Draft, because their other criteria are not approved. How a run survives, pauses and handles long work is in [agent runs](agent-runs.md).

## What the person can do

```mermaid
flowchart LR
    W[Answer in progress] --> L[Leave and return]
    W --> S[Add a message]
    W --> X[Stop]
    W --> D[Finished answer]
    S --> W
    D --> F[Follow-up in the same conversation]
```

They see each search and page as it happens. **Sources come from the system prompt.** It tells the model to answer from pages, link the ones it used and say when they do not contain the answer. No code checks the links.

## Rules

| Rule                | Behavior                                                                                                                                                                                     |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who sees a thread   | Only its owner. It is deleted when they leave the workspace, and a run in progress ends.                                                                                                     |
| Page access         | Every tool call reads as the person who asked, with the access they have at that moment.                                                                                                     |
| Old answers         | Keep their words when a page changes, is restricted or is deleted. Only the person who already read them sees them.                                                                          |
| Several connections | Each has its own name, endpoint, API key and models. The owner picks the default. Each thread keeps the model it started on, which anyone can pick. A failure never switches keys or models. |
| Who manages them    | Only the workspace owner. The endpoint receives restricted page text that admins cannot read.                                                                                                |
| Keys                | Encrypted, never returned to a browser. Changing the address requires entering the key again.                                                                                                |
| Addresses           | Public HTTPS in the OpenAI chat format. The operator can allow a private one, such as a local Ollama.                                                                                        |
| Logs                | Never contain keys, questions, answers or page text.                                                                                                                                         |

## Scope

**Outcome.** A teammate can find out why something happened without interrupting anyone.

**Not included.** Shared conversations, meetings and issues as sources, agents, schedules, connected tools, parallel helpers, a sandbox and paired Macs.

**Base.** `main`, after the shared pages pull request is merged. The four pull requests build on each other in order.

## Implementation

| PR                         | Works afterwards                                                                              | Affected paths                                                                                                                                                                                                                                                                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Connect a model         | The owner adds, tests and picks model connections in Settings.                                | `packages/db/prisma` (migration), `packages/shared/src/{access,contracts,endpoints}.ts`, `apps/api/src/platform/env.ts`, `apps/api/src/modules/models/models.service.ts` (new), `apps/web/src/features/workspace/screens/settings.tsx`, `apps/web/src/features/models/screens/models.tsx` (new), `scripts/stack/stack.ts`                     |
| 2. Ask on a durable worker | A member asks, watches the steps, leaves, returns or stops. Killing the worker loses nothing. | `packages/db/prisma` (migration), `apps/api/src/worker.ts` (new), `apps/api/src/services/{runs,ask}.ts` (new), `apps/api/src/modules/runs/runs.repository.ts` (new), `apps/api/src/app/routes.ts`, `apps/web/src/routes/ask.tsx` (new), `apps/web/src/routes/brain.tsx`, `apps/web/src/app/app.tsx`, `compose.yaml`, `scripts/stack/stack.ts` |
| 3. Long questions          | Messages during a run, summaries, the four guards, Continue, and money or tokens used.        | `apps/api/src/services/{runs,ask,models}.ts`, `apps/web/src/routes/{ask,models}.tsx`                                                                                                                                                                                                                                                          |
| 4. Conversations           | Follow-ups, a list of conversations and starting a new one.                                   | `apps/api/src/services/ask.ts`, `apps/web/src/routes/ask.tsx`, `apps/web/src/routes/conversations.tsx` (new), the question set (new)                                                                                                                                                                                                          |

**Reuse.** `searchPages` and `readPage` in `apps/api/src/modules/pages/pages.service.ts` become the two tools. `enter` in `gate.ts` checks membership for each tool call. `components/markdown.tsx` shows answers. The worker is a second entry point of the API package, so it uses the same services and access rules. The Vercel AI SDK makes one `streamText` call per step, and our code saves between steps.

**Risks.**

- **The queue crosses workspaces.** A job holds only the workspace and run IDs. Everything after that runs inside the workspace’s policies. The API can add jobs but the browser never reaches the queue.
- **pg-boss is new here.** If it fails the crash cases in PR 2, use the queue from the prototype.
- **Some providers need their reasoning sent back.** Save the provider’s whole reply with each step. It goes back only within the run, to the endpoint and model that wrote it, because another model or endpoint cannot check its signatures.
- **A model request can take minutes.** Open a database transaction for each tool call and close it before calling the model.
- **The search can miss a page.** It goes by [words and meaning](README.md#search), and a labeled test holds its quality. A page that fits only loosely can still stand too low.

## Verification

Start with a team of two. Both can read “Launch plan”. Only the first can read “Pricing”. A scripted model server gives fixed replies, so these tests cost nothing.

| PR  | Case             | Action                                                                   | Expected evidence                                                                        |
| --- | ---------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| 1   | Connect          | Owner adds two connections and tests both                                | Both work. The key appears in no response or log                                         |
| 1   | Refused          | An admin, another workspace and a private address try                    | Three refusals and no change to the stored connection                                    |
| 1   | Unsuitable model | Test a model that cannot call tools                                      | A clear message. The connection in use keeps working                                     |
| 2   | Reason           | Ask why the launch moved                                                 | An answer with a working link to “Launch plan”                                           |
| 2   | Access           | Both people ask about pricing                                            | The second person’s model requests contain no word of “Pricing”                          |
| 2   | Crash            | Kill workers at random moments during 50 runs of 40 steps each           | Every run completes. No finished step is repeated, lost or out of order                  |
| 2   | Frozen worker    | Pause a worker until another takes its run, then wake it                 | Its write is refused and the answer is unchanged                                         |
| 2   | Leave and return | Close the browser, restart the API and open the conversation again       | The same steps in the same order, still going                                            |
| 2   | Sent twice       | Repeat the same request                                                  | One question and one run                                                                 |
| 2   | Stop             | Press Stop during a model request                                        | The request is cancelled and the text so far is kept                                     |
| 3   | Change direction | Send a message during step 5                                             | Step 6 contains it. Steps 1 to 5 are not repeated                                        |
| 3   | Long             | Run 200 steps on a model with a small window                             | It completes after several summaries. The question and later messages are still followed |
| 3   | Full trace       | Open that run afterwards                                                 | All 200 steps with their original tool results, and where each summary took over         |
| 3   | Guards           | Silent provider, one call repeated, budget used up, 500 steps            | Each pauses with its reason. Continue goes on from there                                 |
| 3   | Usage            | One endpoint reports a charge, one does not, and a worker is killed once | The exact charge, tokens only, and “at least”                                            |
| 4   | Follow-up        | Ask “Who decided that?”                                                  | The model receives the earlier messages. A new conversation receives none                |
| 4   | Someone else     | Open another person’s conversation by its address                        | Not found, also for the workspace owner                                                  |
| 4   | Unchanged        | Search and edit pages as before                                          | Existing `pages` tests pass without edits                                                |

- [ ] Run `pnpm run verify`, `pnpm run test:db` and `pnpm run test:e2e`.
- [ ] Drive each new screen with the [verify-runhall](../../.agents/skills/verify-runhall/SKILL.md) skill and attach its evidence.
- [ ] In PR 2 and 3, ask a few short and long questions on the real model with the existing test key and invented pages only.
- [ ] In PR 3, state 10 facts and instructions early in a long run on the real model, let it summarize three times and ask for them. Report how many survive.
- [ ] In PR 4, ask 20 questions the invented pages answer and 10 they do not. Read every reply. Report correct answers, correct page links and honest “not in the pages” replies.

## Final step of every PR · Update and verify documentation

- [ ] Search the repository for Ask, runs, worker, model connections, `AUTH_SECRET` and “no AI runtime”. Compare every reference with the verified behavior.
- [ ] Turn the affected part of this plan and of [agent runs](agent-runs.md) into a description of what was built. Update [architecture](README.md), `README.md`, `AGENTS.md`, `.env.example` and the feature map of verify-runhall.
- [ ] Leave meeting notes and story criteria as they are. Raise any mismatch before closing.
- [ ] Render the diagrams, check links and rerun the affected verification. Attach the results.
