# Inference and personal clients

```mermaid
flowchart LR
  A[Identify workspace, actor and thread mode] --> B{Shared?}
  B -->|Yes| C[Workspace worker and API billing]
  B -->|No| F{Eligible personal plan selected?}
  F -->|No| C
  F -->|Yes| D[Private run on paired device]
  D -->|Confirmed stopped| G[Owner reviews permitted content]
  G -->|Explicit share| H[New shared thread]
  H -->|Next request| C
```

## MODEL-1 Bring an endpoint

Draft · First · [Source](../meetings/2026-12-24/decisions.md#model)

As a self-hosting operator, I want to set a model, base URL and key so the company can use its own inference.

1. A test request reports support for structured results, streaming and tool calls separately.
2. A backend-only key never appears in browser responses, logs or exports.
3. An incompatible response returns a diagnostic and leaves the prior working configuration active.

## MODEL-2 Account for usage

Draft · First · [Source](../meetings/2026-12-24/decisions.md#model)

As a founder, I want to see usage by function and limit it for each provider and person so I know what recurring work costs.

1. Attribute model, measured tokens, latency and available cost to each job. Attribute them to the person it was for, the agent and the provider too, also after one of them is gone.
2. An unavailable price is shown as unknown, never zero.
3. An exhausted provider marks the run resumable without changing billing identities. This also applies to a provider whose monthly budget is used up. Work with other providers goes on, and the person can continue with one of them.
4. The owner can set a monthly budget for each provider. Nothing limits a provider without one, and its card says so.
5. The owner and admins can set a weekly budget for each person, in dollars or tokens. It covers all their work and starts again on Monday. When it is used up, that work pauses and says to ask the owner or an admin. Everyone else goes on. Only the person, the owner and admins see the amount.
6. The owner and admins can see cost and tokens for each of the last 12 calendar months, and by person, role, agent, provider and model. Someone with several roles counts in each of them, and the page says so.
7. I can see my own usage and what is left of my weekly budget behind my picture, and nobody else’s.
8. For my own Claude and ChatGPT plans I can see what my work in Runhall would cost through the API, its tokens by model and by day or hour, and what is left of the limits where the provider says so. Nobody else sees it, and it counts in no budget.

## MODEL-3 Use a personal client

Draft · First · [Source](../meetings/2026-12-25/decisions.md#model)

As a member, I want to use an eligible personal subscription for private work with a company agent on my paired device.

1. Before starting, I can see the workspace, device, model, payer and audience. A supported personal sign-in stays on my device. I can disconnect that device independently.
2. Only my own eligible requests or expressly authorized personal schedules can use my plan. Tasks that my agent hands to other agents, threads that it starts and drafts of skills for such a request stay on the same device and plan. A teammate’s reply, workspace webhook or shared automation never uses it. No personal provider credentials reach the workspace server.
3. If the device disconnects or reaches a limit, shared jobs continue independently. The personal job waits for the device and goes on by itself. After a limit, a lost sign-in or paid extra usage it pauses, says why and goes on only when I say so. Using workspace credits requires an explicit choice and reconciliation of any previous side effects.
4. Personal subscription runs require Only me from creation through termination. Other members cannot discover, watch, join, answer or take over. A local harness connection alone grants no subscription rights.
5. Where eligible, I can select [Claude Code](../research/t3-claude.md) or [Codex](../research/t3-codex.md) on my paired Mac and stay in Runhall chat. Claude handles its own sign-in. For Codex, I can authorize ChatGPT plan usage separately from signing in to Runhall. If the effective account or billing method is uncertain or changes, tell me before starting or resuming paid work.
6. Both providers show progress and questions in my private thread. I can answer the same question from my inbox or the thread once. Reopening the interface does not launch a second run. A cancelled request cannot resume work.

## MODEL-4 Run it independently

Draft · First · [Source](../meetings/2026-12-24/decisions.md#model)

As a maintainer, I want a documented multi-tenant setup so I can host independent workspaces on the same installation.

1. A clean machine can initialize a database and run the web app, worker and API without a hosted control plane.
2. On first run, the owner creates the initial workspace through a setup wizard. Subsequent visits open the workspace.
3. Workspace creation leaves all other workspaces unchanged. Installation controls stay outside workspace settings.

## MODEL-5 Offer managed hosting

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#model)

As a founder, I want the option to pay for hosting without changing how my company runs.

1. The managed deployment runs the same versioned application, workflows and data format as self-hosting.
2. Managed hosting uses the same workspace creation and sign-in flow without adding hosting controls inside the workspace.
3. A managed-host account is unnecessary to use an independent installation.

## MODEL-6 Pair an execution environment

Draft · First · [Source](../meetings/2026-12-24/decisions.md#model)

As a member, I want to connect a computer to one workspace so I can run agents on that device from the web app.

1. My computer shows a link and a short code. I sign in, choose the workspace, enter the code and allow the computer that the page names. The code only confirms the computer and is never in the link. After ten minutes, after use and after five wrong tries, the link and the code connect nothing.
2. Only I see my devices. Show availability, eligible providers, access and billing for each one. Connecting alone imports no files, credentials or other workspace data. Connect the same device separately in each workspace.
3. I can disconnect just that device from that workspace. It stops accepting work, and its runner removes itself, at the latest when the computer is on again. The files of my threads stay, and the question before it says where. The same happens when I leave the workspace. Other devices and shared workers continue independently.

## MODEL-7 Choose where an agent runs

Draft · First · [Source](../meetings/2026-12-25/decisions.md#model)

As a teammate, I want to choose an environment for one request while preserving the defaults for everyone else.

1. Choose an eligible environment in chat, where my devices stand beside the models of the workspace. The company server and Runhall Cloud use the workspace API. Personal subscription billing is available only in Only me on an eligible paired device. Show the payer as read-only. Show when a device is offline before sending a request. My next Only me thread with the same agent starts with what I chose last.
2. The workspace default applies to new shared jobs unless an agent has its own override. Scheduled jobs, webhooks and teammate replies cannot select another person’s device or subscription.
3. Only I can follow my personal run, in the web app. After it stops, I can contribute permitted content through [a shared copy](providers.md#model-11-share-a-finished-private-conversation).

## MODEL-8 Recover an interrupted run

Draft · First · [Source](../meetings/2026-12-24/decisions.md#model)

As a member, I want to decide what happens when my computer disconnects or my subscription reaches a limit so I can finish work without paying twice.

1. Run history identifies the originating agent, environment, model, last confirmed effect and reason for interruption within the viewer’s access.
2. Waiting incurs no new company charge, holds up nothing else and has no time limit. Before continuing elsewhere, show the permitted context, remaining work, destination and estimated cost or an explicit unknown cost.
3. Explicit recovery starts a new, separately funded private run with permitted context and prevents the old device from resuming the same work. A confirmed delivery is never resent. An uncertain delivery requires reconciliation before retry. Recovery never shares the thread.

## MODEL-9 Choose an environment for a thread

Draft · First · [Source](../meetings/2026-12-25/decisions.md#model)

As a thread creator, I want to see who can join a conversation and where each person’s requests will run.

1. Choose Shared or Only me. Show the effective host, audience, model provider and payer. Apply request, thread, agent and workspace preferences in that order only within the allowed choices.
2. Shared requires the workspace API on the company server or Runhall Cloud. My devices are not offered there. Reject personal billing and personal credentials at dispatch, including stale clients, retries, scheduled jobs and MCP requests. Offer a private spinoff for personal work.
3. Only me permits a workspace-funded private run or an eligible personal run. Selecting Shared on an empty draft requires a workspace host and shared connectors before starting. Never silently change who pays. Changing defaults cannot move a running job. When I disconnect a device, its threads pause until I choose something else.
4. Following a private session from another device as the same user does not change its host. The initial design offers no general transfer of live provider sessions across machines. [Research](../research/thread-sharing.md) distinguishes remote control, moving history and team sharing.

## MODEL-10 Use the full workspace on macOS

Draft · First · [Source](../meetings/2026-12-25/decisions.md#model)

As a Mac user, I want the whole web experience in the Electron app so I can use desktop features without switching between two products.

1. Sign in to a self-hosted or managed installation and use the same workspace navigation, records, permissions and live updates as on the web. Opening the desktop app requires no local model subscription or device pairing.
2. On the Mac, I can use system audio for a remote meeting, pair my device for eligible jobs and manage local harnesses. Each capability has its own permission. Starting a recording does not move an agent run or change billing.
3. Denying a native permission leaves the rest of the workspace usable. Closing the app releases local capture and leaves server jobs running. Returning in a browser opens the same saved work.

The first desktop release targets macOS only. Windows desktop support is a future option.

## MODEL-11 Share a finished private conversation

Draft · First · [Source](../meetings/2026-12-25/decisions.md#model)

As the creator of a private conversation, I want to share what I learned with teammates after the run stops so they can continue the work on company resources.

1. Offer **Share with workspace** after confirmed completion or stop. Running, waiting for input, paused, reconnecting and unknown states remain private. Recheck state and access when publishing. If the run resumed, create nothing.
2. Preview the destination workspace, audience, permitted messages and citations. Allow omissions or a summary. Use only material the user may share through a supported path. Where transcript reuse is unverified, offer a user-supplied summary. Never automatically publish a provider link.
3. Proposed behavior — create one independent Shared thread in the same workspace with a read-only copy of the reviewed history. Preserve speaker attribution and mark imported text as history. Exclude credentials, private tool data, hidden context, live session handles and inaccessible references. No pending question or past tool action is replayed.
4. The creator initially owns the shared copy. Eligible teammates may join, take ownership and reply there. The first new request starts a fresh workspace-funded run with shared tool connections. Sharing alone triggers no inference or writes to external tools.
5. The private source stays private. Later messages on either side never synchronize. Canceling creates nothing and duplicate submissions return the same shared copy. A teammate cannot discover or resume the original.

See [provider terms and T3 Code source](../research/thread-sharing.md). The copy requires no live session migration.

Built for threads on company models and on my devices, see [the design](../architecture/README.md#share-after-a-private-run). Still open: a summary that I write instead of the messages, and a list of citations beside the links in the text.
