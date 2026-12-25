# One workspace gateway for local harnesses

Updated 25 December 2026 · Research and prototype proposal. The endpoints and interactions in FigCraft are illustrative. No provider or harness was connected.

## What T3 Code does

T3 Code exposes two related capabilities.

- **Outside agents** can register an HTTP MCP endpoint, sign in with OAuth, inspect available projects and threads, launch work and follow it. A client supplies the target explicitly. T3 reserves some operations for agents already running inside a thread. Its [outside agents guide](https://t3.codes/docs/outside-agents) documents the client setup, grants, revocation and retry behavior. The [invocation context](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/mcp/McpInvocationContext.ts) distinguishes a thread caller from an external client. The [HTTP server](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/mcp/McpHttpServer.ts) limits credential acquisition for launched agents.
- **The optional MCP gateway** lets T3 Code sign in to configured servers for its agents. Its [tools guide](https://t3.codes/docs/tools) describes configuration per environment, project overrides and differences in client support. Those docs do not establish that an arbitrary outside client automatically receives all downstream tools through the outside-agents endpoint.

Runhall would combine app controls and workspace tools behind one workspace address. A team changing its calendar integration should see that change in every authorized harness without distributing a configuration file.

## Proposed connection

1. An operator registers tool definitions under Connections. Each member authorizes their own accounts. Following the [December 25 review](../meetings/2026-12-25/decisions.md#link), a member selects Codex, Claude Code or Gemini in the desktop app. The companion handles the workspace binding and client configuration. T3 Code is the architectural reference. The authorization screen names the company, account, client and actions. Local model access and subscription billing stay separate.
2. The gateway binds the grant to one workspace and member. A Runhall-launched worker receives a short-lived identity tied to the workspace, authenticated runner and run. A local app connection alone cannot accept jobs on that computer. Pairing a companion is a separate step.
3. Expose a small set of native actions for the brain, issues, threads and runs. For connected services, expose authorized tools under stable, distinct names. Use paginated discovery, advertise changes when supported and refresh stale lists. For a large catalog, evaluate a search and describe interface before loading every schema into every prompt.
4. Each call goes through the workspace service that handles the equivalent web action. Recheck membership, grants, resource visibility and any agent restrictions. Use the same tool definitions on hosted and local workers. If a capability depends on a device-local resource, show its availability and keep the device binding explicit.
5. The gateway uses separate credentials for downstream calls. Validate the incoming token’s audience and never forward it as a provider credential. Keep provider secrets out of the model and local configuration. Record the client, principal, workspace, target, request ID and outcome without storing sensitive payloads by default.

The design follows MCP’s [Streamable HTTP transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http), [authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization), [tools](https://modelcontextprotocol.io/specification/latest/server/tools) and [security guidance](https://modelcontextprotocol.io/specification/latest/basic/security_best_practices). Some local clients support only stdio. A small bridge could support them later. The initial prototype assumes a remote MCP client with OAuth.

## Whose account does the tool use?

The gateway checks the thread mode before resolving an account. Personal grants are limited to [private sessions](../requirements/integrations.md#link-9-keep-personal-connections-private). For shared work use the [agent’s dedicated connection](../requirements/integrations.md#link-10-choose-a-connection-for-each-agent-tool) when configured. Otherwise use the [workspace default](../requirements/integrations.md#link-11-set-default-connections-for-shared-work) for that connector.

| Cleo’s action                                                   | Effective sender                                   |
| --------------------------------------------------------------- | -------------------------------------------------- |
| Mira asks privately using her session Gmail                     | Mira’s authorized account                          |
| Mira starts a shared draft, Jay chooses Send, no agent override | Company default team@example.com                   |
| The same shared action with Cleo’s dedicated sales inbox        | sales@example.com                                  |
| Jay takes ownership or the scheduled follow-up runs             | The same configured company account                |
| Cleo’s dedicated mailbox disconnects                            | Fail the step, even with a healthy company default |
| No company connection exists and both users have personal Gmail | Fail the shared step and show the setup path       |

Calendar, GitHub and custom tools follow the same rule separately. A company-default calendar can coexist with a dedicated Gmail account. Keep the initiator and responder visible for accountability. Never accept a tool argument as authority to switch identities. A harness opening a shared thread through MCP must use its workspace settings. Its local authentication cannot be passed through as the thread’s provider or sender.

## Shared threads

[T3 Code’s sidebar](https://t3.codes/docs/thread-sidebar) distinguishes deferring work from settling it. Snoozing keeps execution alive. A new message, question, approval or failure can bring the thread back early. A settled conversation is searchable and a reply reactivates it.

In Runhall, every participant sees the same snooze state. If Mira snoozes the Northstar thread and Ana wakes it, both clients see it return. A scheduled wake from an older snooze must leave a newer one intact. The proposal keeps ordinary progress quiet and surfaces a new decision in the inbox. Thread visibility and workspace isolation still apply.

## First integration test

Start with clean configurations for Codex, Claude Code and Gemini. Check each integration separately for supported configuration and authentication methods. Enable each in the desktop companion for Forma Labs. Search for BIL-42, follow the GitHub reference, ask Atlas to check production and reconnect after losing the launch response. Verify one run and one issue link. Snooze from the first client, wake from the web app, then revoke only that client. Confirm that the second harness can still reach the workspace and that a Juniper ID returns no data. Compare tool discovery cost and time to first useful action against direct configuration.

The main trade-off is availability. Gateway outages affect every remote tool. Identify the affected calls, preserve receipts and reconcile uncertain writes before retry. The gateway also cannot establish whether a provider permits using a personal subscription. See [provider research](providers.md).
