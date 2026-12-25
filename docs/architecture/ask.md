# Ask the Brain

**Proposed design, 25 December 2026. Nothing here is built.** Building starts when the founder approves it.

A member asks a question. A model searches and reads the workspace’s pages, then answers with links to the pages it used. It covers parts of [MEM-2](../requirements/company-brain.md#mem-2-ask-for-a-reason), [MEM-13](../requirements/company-brain.md#mem-13-ask-the-brain-in-conversation), [MODEL-1](../requirements/providers.md#model-1-bring-an-endpoint) and [MODEL-2](../requirements/providers.md#model-2-account-for-usage). Those stories stay Draft.

## In scope

- Connect one or more models to a workspace and pick the one Ask uses.
- Ask a question about pages and watch the answer arrive.
- Follow page links, ask follow-ups and return to earlier conversations.
- Stop an answer, see why one failed and ask again.

**Later.** Shared conversations, meetings and issues as sources, agents, schedules, connected tools and paired Macs.

## What a person sees

1. They type a question on the brain page. A conversation opens and shows steps such as “Searching pages” and “Reading Launch plan”.
2. The answer streams in as the model writes it, with links to pages.
3. They can ask a follow-up, stop an answer or start a new conversation.
4. If something fails, they see why and can ask again.

```text
Why did the launch move?

  Searched pages for “launch”
  Read Launch plan

It moved from May 4 to May 11 because the billing fix was not ready.
Source: Launch plan

[ Ask a follow-up                              ] [Ask]
```

Leaving the page does not stop an answer. It finishes and is there on return, so opening a source is safe.

A conversation is visible only to the person who started it. Sharing comes with shared threads.

## How it works

`streamText` from the Vercel AI SDK runs the loop inside the API. The model gets the conversation and two tools.

```mermaid
flowchart LR
  Q[Question] --> L[Loop in the API]
  L <--> M[Chosen model]
  L <--> T[Search and read pages as the asker]
  L --> A[Answer streams to the browser and is saved]
```

- `search_pages` runs the search that people already use. It matches words, so the prompt tells the model to try other words when it finds nothing.
- `read_page` returns a page’s current Markdown.

Both tools run as the person who asked, so the access rules on [pages](README.md#shared-pages) apply without new code. Neither can write.

**Sources are a matter of prompting.** The system prompt tells the model to answer from pages, link the ones it used and say when they do not contain the answer. No code checks the links. A page link opens the current page under its normal access rule.

An answer stops after 8 model requests or 2 minutes. If the API restarts while an answer is being written, it counts as failed and the person asks again. Resuming work after a crash comes with agents, which need it.

An old answer keeps its words when a page later changes, is restricted or is deleted. Only the person who already read it can see it.

## What is stored

| Record             | Holds                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------- |
| `model_connection` | Any number for each workspace. Name, address, encrypted key and models. Ask uses one of them. |
| `thread`           | One conversation. Belongs to a member and is deleted when they leave the workspace.           |
| `message`          | A question or an answer. An answer also has its status, connection, model, tokens and time.   |

Each table gets a row-level security policy like every other workspace table. Logs never contain questions, answers or page text.

## Model connections

A workspace can have several connections, each with its own name, address, key and models. Any endpoint in the OpenAI chat format works, including OpenRouter, OpenAI and Ollama. The owner picks which connection and model Ask uses. Agents can pick from the same list later. A Test button shows whether the model can call tools, which Ask needs.

- Only the workspace owner manages connections, because the endpoint receives text from restricted pages that admins cannot read.
- Keys are encrypted and never sent back to the browser. Changing an address requires entering the key again.
- Addresses must be public HTTPS. The operator can allow a private one, such as a local Ollama, in the environment.

## Build plan

Shared pages must be merged first. Each step below is one pull request that works on its own.

### 1. Connect a model

- **Result.** The owner opens Settings, adds two connections, tests them and picks the model for Ask.
- **Change.** The `model_connection` table, its endpoints, key encryption with a new secret in the environment, the address rule and the settings screen.
- **Check.** A key never appears in a response or log. An admin and another workspace are refused. A private address is refused unless the operator allows it. A model without tool calls fails the test with a clear message.

### 2. Ask one question

- **Result.** A member asks why the launch moved, watches the answer arrive and opens the linked page.
- **Change.** The `thread` and `message` tables, the loop, both tools, the system prompt, the streaming endpoint and the conversation screen. The browser side uses `useChat` from the same SDK, so there is no streaming code of our own.
- **Check.** Two people ask the same question, and only the one with access gets an answer from the restricted page. Stop, a provider error, a time limit and an API restart each end in a clear state. Then a few questions run on the real model.

### 3. Continue a conversation

- **Result.** A member asks follow-ups, finds earlier conversations in a list and starts a new one.
- **Change.** Earlier messages go to the model, and the list screen is added.
- **Check.** A follow-up such as “Who decided that?” works without repeating the topic. A new conversation knows nothing of the old one. Nobody else can open either.

### 4. Try it on real questions

- **Result.** We know how good the answers are before anyone depends on them. This lands with step 3.
- **Change.** About 20 questions with an answer in invented pages and 10 without, plus prompt fixes.
- **Check.** A person reads every answer. Count the correct ones, the right page links and the honest “not in the pages” replies. If search misses too much, improving it is the next decision.

Automated tests use a scripted model server, so they cost nothing. The real model uses the existing test key and invented pages only. Steps 1 to 3 also update the wireframes and the feature map used for browser checks.
