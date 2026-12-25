# MEM-13 · Ask the brain in conversation

```mermaid
flowchart LR
    Q[Ask on the brain page]:::new --> L[Our loop in the API]:::new
    L <--> M[Model the owner picked]:::new
    L <--> T[Search and read tools]:::new
    T --> P[(Pages the asker can read)]
    L --> A[Answer streams in and is saved]:::new
    A -->|page link| O[Existing page screen]
    classDef new stroke-width:3px,stroke-dasharray:6 4
```

Dashed boxes are new. Solid ones exist and stay the same.

**Change.** A member asks a question and gets an answer from the workspace’s pages, with links to the pages used. Search, pages and who can read them stay unchanged.

**Proposed, 25 December 2026. Nothing here is built.** Building waits for the founder’s approval. It covers parts of [MEM-2](../requirements/company-brain.md#mem-2-ask-for-a-reason), [MEM-13](../requirements/company-brain.md#mem-13-ask-the-brain-in-conversation), [MODEL-1](../requirements/providers.md#model-1-bring-an-endpoint) and [MODEL-2](../requirements/providers.md#model-2-account-for-usage). Those stories stay Draft.

## One question

```mermaid
sequenceDiagram
    actor P as Person
    participant A as API loop
    participant D as Pages
    participant M as Model
    P->>A: Why did the launch move?
    A->>A: Save question and empty answer
    loop Up to 8 model requests or 2 minutes
        A->>M: Conversation and tools
        M-->>A: Search “launch”, then read Launch plan
        A->>D: Run the tool as this person
        D-->>A: Only pages they can read
    end
    M-->>P: Answer streams through the API
    A->>A: Save the finished answer
```

The Vercel AI SDK runs the loop with `streamText`, and `useChat` shows it in the browser. **Sources come from the system prompt.** It tells the model to answer from pages, link the ones it used and say when they do not contain the answer. No code checks the links.

## States of an answer

```mermaid
stateDiagram-v2
    [*] --> Writing
    Writing --> Complete: model finished
    Writing --> Stopped: person pressed Stop
    Writing --> Failed: provider error, time limit or API restart
    Stopped --> [*]
    Complete --> [*]
    Failed --> [*]: Ask again adds a new answer
```

Leaving the page changes nothing. The answer finishes and is there on return.

## What is stored

```mermaid
erDiagram
    WORKSPACE ||--o{ MODEL_CONNECTION : "has (new)"
    MEMBERSHIP ||--o{ THREAD : "owns (new)"
    THREAD ||--o{ MESSAGE : "contains (new)"
    MODEL_CONNECTION |o--o{ MESSAGE : "answered with"
    MODEL_CONNECTION {
        text name
        text address
        text sealed_key
        text models
    }
    THREAD {
        uuid owner
    }
    MESSAGE {
        text body
        text status
        text model
        int tokens
        int duration
    }
```

| Rule                | Behavior                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Who sees a thread   | Only its owner. It is deleted when they leave the workspace.                                                        |
| Old answers         | Keep their words when a page changes, is restricted or is deleted. Only the person who already read them sees them. |
| Several connections | Each has its own name, address, key and models. The owner picks the one Ask uses. A failure never switches keys.    |
| Who manages them    | Only the workspace owner. The endpoint receives restricted page text that admins cannot read.                       |
| Keys                | Encrypted, never returned to a browser. Changing the address requires entering the key again.                       |
| Addresses           | Public HTTPS in the OpenAI chat format. The operator can allow a private one, such as a local Ollama.               |
| Logs                | Never contain keys, questions, answers or page text.                                                                |

## Scope

**Outcome.** A teammate can find out why something happened without interrupting anyone.

**Not included.** Shared conversations, meetings and issues as sources, agents, schedules, connected tools, paired Macs and resuming an answer after a crash.

**Base.** `main`, after the shared pages pull request is merged. The three pull requests below build on each other in order.

## Implementation

| PR                         | Works afterwards                                                         | Affected paths                                                                                                                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Connect a model         | The owner adds, tests and picks model connections in Settings.           | `packages/db/prisma` (migration), `packages/shared/src/{access,contracts,endpoints}.ts`, `apps/api/src/infra/env.ts`, `apps/api/src/services/models.ts` (new), `apps/web/src/routes/settings.tsx`, `apps/web/src/routes/models.tsx` (new), `scripts/stack.mjs`  |
| 2. Ask one question        | A member asks, watches the answer arrive, stops it or opens a page link. | `packages/db/prisma` (migration), `apps/api/src/services/ask.ts` (new), `apps/api/src/repositories/thread-records.ts` (new), `apps/api/src/controllers/routes.ts`, `apps/web/src/routes/ask.tsx` (new), `apps/web/src/routes/brain.tsx`, `apps/web/src/app.tsx` |
| 3. Continue a conversation | Follow-ups, a list of conversations and starting a new one.              | `apps/api/src/services/ask.ts`, `apps/web/src/routes/ask.tsx`, `apps/web/src/routes/conversations.tsx` (new), the question set (new)                                                                                                                            |

**Reuse.** `searchPages` and `readPage` in `apps/api/src/services/pages.ts` become the two tools. `enter` in `gate.ts` checks membership for each tool call. `components/markdown.tsx` shows answers. It already opens page links and never loads images.

**Risks.**

- **Search matches words, not meaning.** The prompt tells the model to try other words. PR 3 measures how often that fails.
- **A model request can take a minute.** Open a database transaction for each tool call and close it before calling the model.
- **A question sent twice.** The browser picks its ID, so the second one returns the first.

## Verification

Start with a team of two. Both can read “Launch plan”. Only the first can read “Pricing”. A scripted model server gives fixed replies, so these tests cost nothing.

| PR  | Case             | Action                                                | Expected evidence                                                         |
| --- | ---------------- | ----------------------------------------------------- | ------------------------------------------------------------------------- |
| 1   | Connect          | Owner adds two connections and tests both             | Both work. The key appears in no response or log                          |
| 1   | Refused          | An admin, another workspace and a private address try | Three refusals and no change to the stored connection                     |
| 1   | Unsuitable model | Test a model that cannot call tools                   | A clear message. The connection in use keeps working                      |
| 2   | Reason           | Ask why the launch moved                              | An answer with a working link to “Launch plan”                            |
| 2   | Access           | Both people ask about pricing                         | The second person’s model requests contain no word of “Pricing”           |
| 2   | Interrupted      | Press Stop, fail the provider, restart the API        | One stopped and two failed answers, each with Ask again                   |
| 2   | Leave and return | Open the page link while the answer is being written  | The finished answer is there on return                                    |
| 2   | Sent twice       | Repeat the same request                               | One question and one answer                                               |
| 3   | Follow-up        | Ask “Who decided that?”                               | The model receives the earlier messages. A new conversation receives none |
| 3   | Someone else     | Open another person’s conversation by its address     | Not found, also for the workspace owner                                   |
| 3   | Unchanged        | Search and edit pages as before                       | Existing `pages` tests pass without edits                                 |

- [ ] Run `pnpm run verify`, `pnpm run test:db` and `pnpm run test:e2e`.
- [ ] Drive each new screen with the [verify-runhall](../../.agents/skills/verify-runhall/SKILL.md) skill and attach its evidence.
- [ ] In PR 2, ask a few questions on the real model with the existing test key and invented pages only.
- [ ] In PR 3, ask 20 questions the invented pages answer and 10 they do not. Read every reply. Report correct answers, correct page links and honest “not in the pages” replies.

## Final step of every PR · Update and verify documentation

- [ ] Search the repository for Ask, model connections, `AUTH_SECRET` and “no AI runtime”. Compare every reference with the verified behavior.
- [ ] Turn the affected part of this plan into a description of what was built. Update [architecture](README.md), `README.md`, `AGENTS.md`, `.env.example` and the feature map of verify-runhall.
- [ ] Update the wireframes of new screens in FigCraft and save the file.
- [ ] Leave meeting notes and story criteria as they are. Raise any mismatch before closing.
- [ ] Render the diagrams, check links and rerun the affected verification. Attach the results.
