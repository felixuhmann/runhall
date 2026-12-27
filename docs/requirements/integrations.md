# Connectors and MCP

```mermaid
flowchart LR
  A[Connect identity] --> B[No content copied]
  B --> C[Explicit workspace activity]
  C --> D[Company brain]
  D --> G[Workspace MCP gateway]
  G --> R{Agent kind}
  R -->|Public| S[Agent connection or workspace default]
  R -->|Private| T[Account of the person using it]
  S --> V{Selected account ready?}
  T --> V
  V -->|Yes| E[Use selected account]
  V -->|No| H[Fail step and identify connection to repair]
  E --> F[Provider receipt] --> C
```

## LINK-1 Connect Gmail

Draft · First · [Source](../meetings/2026-12-24/decisions.md#link)

As a teammate, I want relevant email threads linked to company work so agents see new commitments.

1. Connecting a mailbox imports zero messages. Sharing one message adds only the selected evidence. Future replies require a separate, visible instruction to follow that thread.
2. Show the effective From address. Use the [agent’s Gmail setting](integrations.md#link-10-choose-a-connection-for-each-agent-tool) through the MCP gateway. For replies, verify the selected mailbox can access the original conversation. Record the provider ID.
3. Disconnecting halts sync and marks related context unavailable until reconciled.

## LINK-2 Track Google Calendar

Draft · First · [Source](../meetings/2026-12-24/decisions.md#link)

As a coordinator, I want meetings and free time available to agents so they can organize the day.

1. For a series created in the workspace, track exceptions and cancellations by occurrence. Reading availability reveals no private event titles, participants or descriptions.
2. Recheck availability before booking and recompute if a slot was taken.
3. An expired sync token triggers reconciliation without duplicating tasks.

## LINK-3 Connect GitHub

Draft · First · [Source](../meetings/2026-12-24/decisions.md#link)

As an engineer, I want decisions linked to live issues and pull requests so progress returns to the company.

1. Installing the app adds no repository history to memory. A workspace-linked issue connects to the originating commitment, and unrelated repository activity stays outside the brain.
2. Receiving the same delivery twice creates one change, and an invalid signature produces none.
3. A merged fix updates engineering status. It never proves deployment or fulfillment of a broader promise.

## LINK-4 Use a user-configured tool in a workflow

Draft · First · [Source](../meetings/2026-12-24/decisions.md#link)

As an agent owner, I want to bind a tool from any compatible MCP server to a workflow so I can use a provider the product has never heard of.

1. I can map a workspace object reference to a discovered tool input and select which result fields contribute to this job. Connecting the server alone copies no content.
2. Two independent servers supporting the same job can be substituted through configuration without new product code. Unselected results and private metadata never enter shared memory.
3. When a tool disappears or a grant expires, the affected step identifies the missing binding and supports reconnection. It never substitutes a broader tool silently.

## LINK-5 Equip agents through MCP

Draft · First · [Source](../meetings/2026-12-24/decisions.md#link)

As a workspace operator, I want to add MCP servers so the framework can use new services.

1. Register a remote MCP endpoint for the workspace. Each member completes their own supported authorization flow. Discover every page of tools available to that member. Select which tools to expose to each agent.
2. Authenticate the runner and invoke the tool using the connection selected for this agent and connector. Only the workspace-scoped result can enter shared run history.
3. A changed tool list refreshes discovery. An incompatible schema requires remapping. A tool-level error counts as a failed operation even if the transport succeeded.
4. In Connections → Plugins, add a plugin from a public GitHub link or by upload. See each skill and server before choosing it, and each part that is left out with the reason. The list shows what every plugin brought. Removing one first names its skills, its servers and the agents that use them, then takes them all away.
5. Add a server for every agent or for one agent only. Owners and admins add the first kind, and whoever can edit the agent the second, also in its **Settings → Tools**. The list names that agent. No other agent can list, choose or call the server, even one of the same person. Deleting the agent deletes its servers and their accounts.
6. Add a plugin for every agent or for one agent only, with its skills and servers. Whoever can edit that agent adds, updates and removes it. The list names the agent, and no other agent can list, load or call any part. The same plugin can be there for everyone and for other agents at once, and a change to one leaves the others as they are.

## LINK-6 Expose memory through MCP

Draft · First · [Source](../meetings/2026-12-24/decisions.md#link)

As a developer, I want my existing agents to consult the company brain so they start with the same context.

1. An authenticated client can search, fetch citations and read a project brief.
2. A revoked client cannot read further passages.
3. The same workspace question in the app and MCP returns matching claim IDs at the same revision.

## LINK-7 Recover after disconnection

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#link)

As an operator, I want to see which inputs are current so I can fix gaps.

1. Each connector shows last successful sync, lag and a reconnect action.
2. Replay a missed webhook from the source cursor without replaying downstream effects.
3. A partial outage labels affected answers and does not hide unrelated sources.

## LINK-8 Connect a local harness to the workspace gateway

Draft · First · [Source](../meetings/2026-12-25/decisions.md#link)

As a teammate, I want to enable my local harness in the desktop app so I can operate the app and use connected tools without installing every server locally.

1. Runhall Desktop manages Codex, Claude Code and Gemini. It handles setup and removal for the selected workspace. The web app manages shared tools. Connect once for a selected workspace. Show the member, harness, workspace and allowed operations at sign-in. Switching workspaces in the browser never retargets the harness.
2. Discover permitted app operations and connected tools through one interface. Search the brain, inspect an issue, start a thread and follow its run. A local and hosted agent with identical grants see the same workspace tools. Server credentials stay on the server.
3. Recheck access for each call and record the actor, client, target and outcome. Reject another workspace’s IDs, including requests that reuse cached results or cursors. Retrying a launch with the same request ID produces one session.
4. Revocation stops further requests from that client, including on an open connection. It leaves other clients, the underlying providers and already started workspace jobs independent. Tool changes propagate without editing local configuration.

## LINK-9 Keep personal connections private

Draft · First · [Source](../meetings/2026-12-26/decisions.md#link)

As a teammate, I want my accounts to stay mine when I share a private agent.

1. Apply the same MCP gateway rules to Gmail, Google Calendar, GitHub and custom tools from the web app, desktop, local harnesses and automations. Authenticate the caller separately from the account used by the tool.
2. Public agents use their own accounts or the workspace defaults, in **Shared** and **Only me** alike. Thread ownership and whoever answers a request have no say in that choice.
3. A private agent uses only the accounts of the person using it. Each teammate signs in separately. The tools an account offers and its credentials stay with that account.
4. If a public agent’s request carries a personal credential reference from an earlier draft, cached grant, prompt or direct MCP call, reject it. Never send from that account. Show which shared connection needs configuring.
5. Record the workspace, initiating user or schedule, decision responder when present, agent, connector, effective account reference and provider receipt separately. Keep credentials and unrelated account data out of history.

## LINK-10 Choose a connection for each agent tool

Draft · First · [Source](../meetings/2026-12-26/decisions.md#link)

As an agent owner, I want Cleo to send from the sales mailbox and use the company calendar regardless of which teammate asks.

1. Open **Settings → Tools** from the agent chat. Show the effective account for each server and the tools it offers. Choose tools and save a version.
2. For a public agent, in both **Shared** and **Only me**, inherit the [workspace default](integrations.md#link-11-set-default-connections-for-shared-work) or select a specific company connection authorized for this agent. Personal accounts cannot be designated as shared overrides.
3. Set Cleo’s Gmail to sales@example.com and inherit the company calendar. Mira starts a shared draft and Jay answers Send. The customer sees sales@example.com. The same address applies after transfer and on a scheduled follow-up.
4. If sales@example.com disconnects, fail the dependent step and identify the broken connection. Never silently substitute the workspace default or a teammate’s account. An authorized editor can explicitly remove the override to restore inheritance.
5. Saving tools makes a version for subsequent runs. Changing an account applies at once. Revocation blocks further use by older versions. An agent-specific grant gives no unrelated agent, client or workspace direct access to that account.
6. A server of one agent uses the account of this agent when it is public, and that of the person using it when it is private. The settings show which.

## LINK-11 Set default connections for shared work

Draft · First · [Source](../meetings/2026-12-25/decisions.md#link)

As a workspace administrator, I want to configure company accounts once so shared agents can work before they have dedicated accounts.

1. In workspace settings choose a company connection for each shared connector, independently of the workspace model provider. Show status and which agents inherit it. Connecting a service imports no account history.
2. With Gmail set to team@example.com and no override, shared threads send from that address. An agent with its own sales mailbox keeps it when the default changes. Show the effective sender on the draft in chat and the inbox.
3. If no eligible connection exists, the affected operation fails with a setup or reconnect path. Other tools continue. A configured personal mailbox never fills the gap.
4. If an account changes while a decision is open, invalidate the old send action and show the revised sender before accepting a new answer. A prior receipt keeps the original account. Reconcile uncertain delivery before retrying.
5. An authorized administrator can replace or revoke a default without affecting other workspaces. Record the actor, changed account reference and time.
6. A server of one agent has no default. Without an account of its own, its tools are unavailable and the settings offer to connect one.
