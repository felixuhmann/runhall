# Ask the Brain

**Proposed design, 25 December 2026. Nothing here is built.** Building starts when the founder approves it.

A member asks a question. A model searches and reads the workspace’s pages, then answers with links to the pages it used. It covers parts of [MEM-2](../requirements/company-brain.md#mem-2-ask-for-a-reason), [MEM-13](../requirements/company-brain.md#mem-13-ask-the-brain-in-conversation), [MODEL-1](../requirements/providers.md#model-1-bring-an-endpoint) and [MODEL-2](../requirements/providers.md#model-2-account-for-usage). Those stories stay Draft.

## What a person sees

1. They type a question on the brain page. A conversation opens and shows steps such as “Searching pages” and “Reading Launch plan”.
2. The answer streams in as the model writes it, with links to pages.
3. They can ask a follow-up, stop an answer or start a new conversation.
4. If something fails, they see why and can ask again.

A conversation is visible only to the person who started it. Sharing comes with shared threads.

## How it works

`streamText` from the Vercel AI SDK runs the loop inside the API. The model gets the conversation and two tools.

- `search_pages` runs the search that people already use.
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

## Tests

A scripted model server covers the tools, access as the person who asked, two separate workspaces, stopping, failures and connections. A short set of questions about invented pages then runs on a real model with the existing test key.

## Order of work

1. Model connections and their settings screen.
2. Conversations and the loop in the API.
3. The Ask and conversation screens, with their wireframes.
4. The question set on a real model.
