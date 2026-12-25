# How Conductor combines multiplayer chats and subscriptions

25 December 2026 · Research for Runhall’s execution environments. The design suggestions below are proposals. No accounts were connected, no paid jobs were run and no provider approvals were requested.

**Can Jay answer in a chat that Mira started?** Yes, [Conductor Cloud](https://www.conductor.build/docs/cloud/collaboration) lets colleagues work in the same live chat. [Cloud also supports personal subscriptions](https://www.conductor.build/docs/cloud/faq). **Does Jay’s reply spend Mira’s allowance?** The public implementation details leave this unanswered. In particular, a reply can steer an already running turn. Even a policy that selects the current author’s credentials at the start of every turn would leave that case unresolved.

The most useful precedent for Runhall is that [OpenAI explicitly lists Conductor under apps with ChatGPT plan usage](https://learn.chatgpt.com/docs/sign-in-with-chatgpt). There is a commercial integration path worth pursuing. The public terms still rule out using Mira’s plan to serve Jay. Keep shared execution on workspace billing while investigating eligibility.

## What we could inspect

The [Melty Labs repositories](https://github.com/orgs/meltylabs/repositories) include an earlier editor and a [Conductor releases repository](https://github.com/meltylabs/conductor-releases) containing a changelog. I found no public source for Conductor’s Cloud worker, multiplayer dispatcher or credential selection. [Conductor’s terms](https://www.conductor.build/terms) describe proprietary software.

I inspected the [published OpenAPI JSON](https://api.conductor.build/v0/openapi.json), the [repository settings schema](https://www.conductor.build/schemas/settings.repo.schema.json) and two independent client implementations. These establish what outside callers can send and observe. Conductor’s own desktop client may use additional private endpoints. Neither the clients nor the contract reveal a provider agreement.

## Trace a teammate’s reply

Conductor’s **organization** is the closest equivalent to a Runhall workspace. Its **workspace** is an isolated working copy and execution environment inside that organization. A **session** is a chat against those files. That distinction matters when adapting their design to multi-tenancy.

The public API identified itself as Roundhouse 0.0.1 with 30 paths and 36 operations on the review date. The following trace combines the schema with the [API guide](https://www.conductor.build/docs/api).

| Step                | What the contract exposes                                                                                                                                                      | What we can infer                                                                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identify the caller | `GET /me` returns `userId`, `organizationId`, `authMethod` and optional workspace context.                                                                                     | The API can identify the caller. The bearer token authenticates access to Conductor.                                                                                                           |
| Mira starts work    | `POST /v0/workspaces` creates a workspace and first session. It can pick the caller’s favorite model. The workspace read includes `creatorId`.                                 | Creation and initial prompt acceptance can succeed independently. Retrying creation after losing the response can create a second workspace.                                                   |
| Open another chat   | `POST /v0/sessions` accepts agent, model and caller-generated session and message IDs. Session reads expose `model` and `resolvedModel`.                                       | Two chats can work against the same files. Reusing the IDs supports retrying a lost response. Model selection alone tells us nothing about the paying account.                                 |
| Jay replies         | `POST /v0/sessions/{sessionId}/messages` accepts `message`, optional `messageId`, `source` and `attachments`. It returns `messageId`, `state` (sent or queued) and `deepLink`. | The public client supplies no payer or provider token in the message. The service could consult caller, session or organization state. There is no receipt identifying which plan was charged. |
| Observe progress    | Read `GET /v0/sessions/{sessionId}/messages?after=…` in `sessionIndex` order and check session status.                                                                         | A queued message can coexist with an idle worker. A message sent while working can steer that very turn. A send receipt alone cannot establish completion.                                     |
| Trigger a routine   | `POST /v0/routines` requires a user API key. A webhook starts fresh work with the creator’s Git and agent credentials. Workspace tokens receive 403 when creating routines.    | This is an explicit creator rule for routines. It leaves the credential type and the interactive chat rule open.                                                                               |

### Two client implementations

- [Rowboat’s TypeScript connector](https://github.com/rowboatlabs/rowboat/blob/main/apps/harbor/packages/server/src/connectors/conductor/api.ts) constructs `conductorApi(key)`, creates the workspace separately and posts `{ messageId: input.messageId, message: input.message }` from `send`. A caller can retry the same prompt with the same UUID. Splitting creation and sending limits duplication if the send times out.
- [AutoGPT’s Python connector](https://github.com/Significant-Gravitas/AutoGPT/blob/master/autogpt_platform/backend/backend/blocks/conductor/_api.py) posts only `{"message": message}` from `send_message`. It gives mutations one attempt and retries reads. Its `list_messages` comment specifically warns that a send receipt ID may fail as a transcript cursor. Resume polling from the last observed transcript row.

For Runhall, store an accepted command, its resulting transcript events and the run’s actual usage separately. When Mira and Jay both answer the same request, accept the first valid answer atomically, close both inbox entries and enqueue one continuation. Replaying a timed-out answer must return the original outcome. A second, distinct answer must see who already resolved it. Deduplicating network retries alone cannot settle a race between two owners.

## How payment is configured

[Cloud onboarding](https://www.conductor.build/docs/cloud/getting-started) accepts a member’s subscription token or API key and offers import where available. Admins can add organization keys in **Settings → Organization → Agents**. The documented precedence is narrow. **A shared API key wins over a personal API key for the same agent.** The guide leaves precedence against a personal subscription unspecified. The [provider guide](https://www.conductor.build/docs/guides/providers) says each chat uses one harness and the selected provider bills usage directly. The settings schema exposes harness and runtime choices, including `claude_provider`, `codex_provider` and executable overrides. Neither source specifies a multiplayer billing algorithm.

### ChatGPT and Codex

Conductor [announced its OpenAI partnership](https://www.conductor.build/changelog/0.89.0-sign-in-with-chatgpt) on 29 September. [Its setup instructions](https://www.conductor.build/blog/sign-in-with-chatgpt) say new users can choose **Continue with ChatGPT** and use Codex without a separate API key or CLI login. Existing setups are preserved. [OpenAI’s user guide](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites) distinguishes identity, consent to spend plan usage and separate infrastructure charges. There is no public mapping from this sign-in to every Cloud execution path.

Under [OpenAI’s published terms, sections 1 and 3.1](https://openai.com/policies/sign-in-with-chatgpt-terms/), persisted tokens stay local under user control. Requests must originate locally or on a runtime controlled solely by that user. Background work needs express authorization. Another person’s activity cannot trigger usage on the subscriber’s account. Pooling is prohibited and access to the plan feature cannot require payment to the app.

Evaluate [the open-source integration](https://developers.openai.com/siwc/token-sharing-open-source/) for the personal companion. For managed hosting, use the [partner inquiry](https://openai.com/form/sign-in-with-chatgpt-interest/) to ask about plan usage, remote execution and billing for multi-author chats. Conductor’s listing establishes that a partner path exists. We have no evidence of an exception for cross-user spending.

### Claude Code

Conductor [states that it runs native Claude Code through the Claude Agent SDK](https://www.conductor.build/blog/claude-subscription-update). Its [harness guide](https://www.conductor.build/docs/reference/harnesses/claude-code) describes a bundled or configured binary and checking the account with `/status`. An environment variable such as `ANTHROPIC_API_KEY` can change how a run is billed.

[Anthropic describes how it meters an individual’s signed-in SDK use](https://support.claude.com/en/articles/15036540). Its [developer rules](https://code.claude.com/docs/en/legal-and-compliance) separately address hosting unmodified Claude Code with built-in authentication and direct user billing under commercial terms. Developers cannot collect or intermediate Claude.ai credentials or route customer requests through personal plan credentials. Use the supported API path for the shared service.

One practical way to lower shared costs is [eligible Claude Team credits](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans). Ten eligible Standard seats at $20 each would contribute **$200 per month** to one linked Console organization, subject to eligibility and a $500 Team cap. Verify consumption with the company’s direct API key. [Third-party linked billing](https://support.claude.com/en/articles/18467148-use-your-claude-platform-account-in-a-third-party-app) is a separate program that excludes these credits.

## What to borrow for Runhall

### Give the conversation a longer life than the worker

[Conductor Cloud](https://www.conductor.build/docs/cloud) builds an organization environment and starts isolated workspaces from a successful build. Rebuilding affects new workspaces. [Vercel describes the sandbox infrastructure](https://vercel.com/customers/how-conductor-moved-parallel-coding-agents-from-the-laptop-to-the-cloud-with-vercel-sandbox). Conductor’s [lifecycle guide](https://www.conductor.build/docs/cloud/working-with-cloud-workspaces) documents sleep after 20 minutes of inactivity and a maximum lifetime of 23 hours and 50 minutes, even during work. Files and chat survive sleep. Running processes can be interrupted.

For us, the workspace should own the shared transcript, pending decisions, tool receipts and run checkpoints. Store the environment version used for each run. After an interruption, a replacement worker can reconstruct authorized context and reconcile any uncertain external action before retrying. If Gmail accepted a message just before the worker disappeared, check the send receipt before sending again. This design allows another teammate to continue without copying a local Codex session between machines.

### Keep ownership and billing independent

Conductor’s [multiplayer UI](https://www.conductor.build/docs/cloud/collaboration) separates following from assignment. A follower stays subscribed when the assignee changes. Presence, typing and live output show who is working. In a [founder interview](https://mastra.ai/podcasts/multiplayer-coding-agents-in-the-cloud-charlie-holtz-conductor), Charlie Holtz describes how agents can reply unnecessarily to a teammate’s FYI.

Runhall keeps its [existing ownership model](../meetings/2026-12-25/decisions.md#dec). Anyone with access can see live work. Owners receive requests. There is no separate follow action or follower role. One idea to test is a **Comment** action for messages addressed only to people, so an FYI never wakes inference.

For example, Mira asks Cleo to draft a renewal. Jay joins as co-owner, comments to Mira and later presses **Send**. The comment costs no model tokens. The decision records Jay as responder. A continuation uses the same workspace budget and the configured sales mailbox. Changing who answers cannot silently change who pays or whose name appears on the email.

| Record separately         | Example                                                                               | When to resolve it                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Audience and owners       | Company members can read, Mira and Jay own requests                                   | Check membership and restrictions on each operation                                               |
| Initiator and responder   | Mira started work, Jay answered                                                       | Record the actor on each event                                                                    |
| Execution and inference   | Workspace worker, company API connection                                              | Select before dispatch, retain through steering and retries, stop on revocation                   |
| Tool authority            | Cleo’s dedicated sales mailbox, otherwise the workspace default if no override exists | Resolve through the gateway and check access again at execution. A broken override blocks sending |
| Scheduling responsibility | Automation owner receives any failure                                                 | Use workspace resources even when the owner is offline                                            |

### How Conductor compares with the existing gateway plan

Conductor’s [hosted MCP server](https://www.conductor.build/docs/api/mcp) lets an external client choose an organization through OAuth with `mcp:tools` scope, check `whoami`, launch work, read results and cancel sessions. [MCP tools configured for agents](https://www.conductor.build/docs/reference/mcp) are the other direction. The [API guide](https://www.conductor.build/docs/api) describes a workspace-scoped `CONDUCTOR_API_TOKEN` in new machine-launched sandboxes and an optional `X-Conductor-Session-Id` for attribution. Those serve application access and tracing. Model billing is separate.

The existing [Runhall gateway design](mcp-gateway.md) binds a local harness to one authenticated user and one tenant. Let it ask the server to start a shared job, follow progress and return the result. The server independently resolves workspace inference and tool permissions. A supplied session ID cannot confer authority. [Conductor warns](https://www.conductor.build/docs/reference/security-and-permissions) that sandbox agents can read provisioned secrets. Keep raw Gmail and GitHub credentials in the gateway and expose only authorized operations to workers.

### Could each teammate bring a plan to the same conversation?

A possible future design would keep a shared conversation in Runhall and treat each personal request as an independent, user-initiated job on that person’s device. Jay would select permitted context, supply his own instruction, see which account would pay and explicitly publish the result. Mira’s worker would never consume Jay’s message, including through automatic context refresh. A private job could finish while someone else changes the shared plan, so its result would need to show which revision it used.

This would trade seamless live steering for lower personal costs. It would also require confirmation that the particular work, client distribution, context sharing and publication are eligible. Simply routing a queue of company tasks to whoever has spare plan allowance would still pool subscriptions. Keep this experiment outside the shared thread’s automatic execution path.

## How to settle the billing question

First ask Conductor which account pays for **a second author’s idle reply**, **mid-turn steering** and **a queued message delivered after reassignment**, separately for Codex and Claude Code. Ask whether the answer changes with an organization API key or a missing personal sign-in. Ask the providers separately which flows Runhall may offer.

If permitted, use two consenting test accounts, a disposable organization and synthetic tasks. Establish separate usage baselines with no unrelated traffic. For each case record the actor, assignment, session, timestamps, displayed billing source, both users’ plan deltas and the organization’s API usage. Never collect credentials. Stop if a test could charge another person without authorization.

| Case                                                                               | What it distinguishes                                                                      |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Both members connected, no organization key, Jay prompts after Mira’s turn is idle | Is the request blocked, charged to the author or associated with an earlier actor?         |
| Jay tries to steer active work, then separately sends after reassignment           | Does the system defer steering, interrupt the original turn or start a separate execution? |
| Organization key enabled alongside personal subscriptions                          | Does the documented API-key preference extend to subscriptions?                            |
| Jay has no personal credential                                                     | Can he read, comment, prompt or only use organization-funded execution?                    |
| A routine creator changes or loses a credential                                    | Does scheduled work fail, ask for reconnection or use another configured source?           |

A coarse usage meter may hide small deltas. Treat ambiguous results as unknown. Observed behavior can explain product mechanics. Only applicable terms or written provider approval can settle permission for Runhall.

**Recommendation for now.** Keep [shared work on company resources](thread-sharing.md) and [eligible personal work on the user’s device](providers.md). After a confirmed stop, share a reviewed copy of permitted material into a new workspace-funded thread. The private provider session stays with its owner. A useful follow-up experiment is a private analysis of a selected shared excerpt, with an explicit choice to contribute the result back. This preserves the value of personal plans without giving colleagues control of a subscriber’s runtime.
