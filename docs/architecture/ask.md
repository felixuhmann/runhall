# Ask the Brain

**Proposed design, 25 December 2026. Nothing here is built.** Building starts when the founder approves it. The [open choices](ask.md#choices-for-the-founder) come first in that review.

Ask lets a member put a question to the workspace and get an answer that links to the exact words behind it. It covers parts of [MEM-2](../requirements/company-brain.md#mem-2-ask-for-a-reason), [MEM-13](../requirements/company-brain.md#mem-13-ask-the-brain-in-conversation), [MODEL-1](../requirements/providers.md#model-1-bring-an-endpoint) and [MODEL-2](../requirements/providers.md#model-2-account-for-usage). Those stories stay Draft.

| In this slice                                       | Later                                                   |
| --------------------------------------------------- | ------------------------------------------------------- |
| Ask from the brain and ask follow-ups               | Shared threads, co-owners and the inbox                 |
| Answers from pages, with sources that open          | Meetings, issues and the graph as sources               |
| Several model connections, one of them used for Ask | A model for each agent, and personal plans on a Mac     |
| Stop an answer and ask again after a failure        | Agents, schedules, connected tools and anything written |

## What a person sees

1. They type a question on the brain page. A conversation opens and shows what is happening, such as “Searching pages” or “Reading Launch plan”.
2. The whole answer appears once its [sources](ask.md#sources) have been checked. Each claim carries a numbered source. Opening one shows the page beside the conversation with the passage highlighted.
3. A follow-up continues the conversation. New conversation starts without any earlier context.
4. If the pages do not say, the answer says so. An answer without a single valid source is labelled that way.
5. If the page changed after the answer, the source still shows the words that were used and says there is a newer version.

## The loop

The loop is our own code on the Vercel AI SDK. The SDK talks to the model and runs the tool calls. Runhall decides what may be read, what is stored and when to stop. The [comparison](../research/agents.md#prototype-comparison) explains the choice.

```mermaid
flowchart LR
  Q[Question saved] --> C[Worker claims the run]
  C --> P[Check access to every page used]
  P --> M[Model request]
  M -->|search or read| T[Read as the asker]
  T --> P
  M -->|answer| K[Check sources and access]
  K --> S[Save answer]
```

**Two tools, both read-only.** `search_pages` runs the search that people already use. `read_page` returns the current revision as numbered passages. The model can search several times with different words, which makes up for a search that matches words and not meaning.

**The model never decides what it may read.** Each tool call opens a workspace transaction as the person who asked, so the row-level security policies on pages apply unchanged. Tool arguments carry no workspace or person.

**Every model request is preceded by an access check.** It covers all pages used so far, including those behind earlier answers in the conversation. If one is no longer readable, the run stops before the next request. Text already sent to the provider cannot be taken back.

**A crash starts the answer again.** Reading twice does no harm, so the run needs no saved intermediate steps. After three attempts it fails and offers Ask again. Agents that write will need a saved step before each effect. That belongs to their slice.

**Reasoning is never stored.** Some models need their reasoning sent back between tool calls. The SDK does that in memory during one run.

**Limits for one answer.** 8 model requests, about 60,000 characters of pages and 2 minutes. One person can ask 30 questions an hour in a workspace. These are starting values.

## Sources

A source is a passage from a page in this workspace, such as one paragraph of “Launch plan”. The model marks a claim with the number of a passage. Code accepts a marker only if that passage was sent to the model in this run, and removes any other. It is stored as page, revision and position in the text. The words are not copied, so they exist once and [page revisions](README.md#shared-pages) never change.

This proves that a source exists and was read. It does not prove that the passage supports the claim. Only the [evaluation](ask.md#proof) measures that.

A follow-up can see earlier answers but cannot cite them. It has to read the page again.

Pages can contain text that tries to instruct the model. The tools cannot write or reach the internet, which limits the harm to a wrong answer. Links in an answer work only when they lead to a page. Any other address appears as plain text, and images are not loaded, so an answer cannot carry page text to another server.

## What is stored

| Record             | Holds                                                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `model_connection` | Any number for each workspace. Name, address, encrypted key and the models to use. One model is marked as the one Ask uses. |
| `thread`           | One conversation. Belongs to one membership and ends with it.                                                               |
| `message`          | A question or an answer, in order. The browser picks the question’s ID, so sending twice asks once.                         |
| `run`              | The work on one question. Status, attempt, worker lease and reason for failure. One active per thread.                      |
| `run_step`         | One model request, written before it is sent. Connection, model, times, tokens and error code. Never any text.              |
| `run_page`         | Each page and revision whose title or text was sent to the model.                                                           |
| `citation`         | Which passage supports which marker in an answer.                                                                           |

Every table is a workspace table with its own row-level security policy. Only the owner of a conversation can read it. The workspace owner gets no exception here.

**An answer is only as readable as its pages.** The database hides an answer when its owner can no longer read any page in `run_page`, or when one is in Trash. It returns if the page or the access returns. This also hides answers where the lost page was only a search result. That is stricter than needed and cannot leak. When a page is purged after 30 days, the answers that used it are deleted with it.

**Usage comes from `run_step`.** It shows model, tokens and time for each question. Cost stays unknown until a price is configured. Logs hold the run ID and an error code, never a question, page or answer.

## Running it

The worker starts inside the API process, next to the daily purge. It claims a run through one database function that returns only IDs, then works as the person who asked. The claim is a lease of about 30 seconds that is renewed while the run is alive. Each claim raises a number, and saving an answer requires the current number, so a worker that lost its lease cannot write. Several API processes can run side by side, and the worker can move to its own process without changing the records.

Saving the answer is one transaction. It checks the lease, the membership and every page once more.

The browser asks for progress about once a second. A live connection can replace that when shared threads need it.

## Model connections

A workspace can hold several connections, each with its own name, address, key and models. Two connections can use the same address with different keys. Any endpoint that speaks the OpenAI chat format works. That includes OpenRouter, OpenAI and local servers such as Ollama.

The owner picks which connection and model Ask uses. Changing it affects the next question. A run keeps the connection it started with. If that connection fails, the run fails with the reason and never moves to another key by itself, because that would send page text to a different provider and charge a different account. The connection Ask uses cannot be deleted until another is picked. Agents can later pick from the same list.

The Test button reports tool calls, structured results and streaming separately. Ask needs only tool calls. A new or changed connection that fails the test is not saved, and the existing ones keep working.

- **Only the workspace owner can manage connections.** Whoever controls the endpoint receives the text of restricted pages that others ask about. Admins cannot read those pages, so they must not be able to choose where the text goes.
- **Each key is encrypted** with a separate secret from the environment and never returned to a browser. Changing the address requires entering the key again, so a stored key cannot be sent to a new server.
- **Addresses are restricted.** The server accepts public HTTPS addresses and checks where the name resolves. A private address, such as a local Ollama, works only if the operator lists it in the environment.
- **The screen says** that page text goes to this provider.

## Proof

Automated tests use a scripted model server, so they are repeatable and cost nothing.

- Access removed, page trashed, page purged and member removed, each before, during and after a run. No later request or screen contains the text.
- Two workspaces with the same questions and titles, following [NFR-01](../NON_FUNCTIONAL.md#nfr-01-workspace-isolation).
- The process killed at random points. Every question ends with one answer or one clear failure.
- A page that tells the model to ignore its rules, and an answer with invented sources and outside links.
- Unique private markers, searched for in logs, `run_step` and error responses.
- An endpoint that resolves to a private address, redirects to one or fails the tool test.

Answer quality needs a real model. A set of about 20 questions with an answer and 10 without uses invented pages. It applies the ratios of [QUAL-1](../requirements/quality.md#qual-1-measure-grounded-recall) to a smaller sample, so it gives an early signal and does not meet that story.

## Order of work

1. Model connections, their test and their settings screen.
2. Conversations, runs and the loop in the API, with the scripted model.
3. Ask, conversation, conversation list and source screens, with their wireframes.
4. The question set on a real model.

## Choices for the founder

| Choice                     | Recommendation                                 | What it costs                                                                                        |
| -------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Who sees a conversation    | Only the person who asked                      | No sharing until shared threads are built. Sharing also needs a rule for readers with less access.   |
| How the answer appears     | Complete, after its sources and access checked | A wait of several seconds with progress shown. Word by word would show text before it is checked.    |
| Which providers            | Several connections in the OpenAI chat format  | Direct Anthropic and Google connections come later. Both are reachable through OpenRouter meanwhile. |
| Who manages connections    | The workspace owner                            | An admin cannot set them up.                                                                         |
| What answers can draw on   | Pages only                                     | Questions about meetings and issues wait for those features.                                         |
| When a member is removed   | Their conversations are deleted                | Nobody can recover them.                                                                             |
| Key for the real-model run | Decided. Use the existing test key             | Invented pages only, within its spending limit.                                                      |
