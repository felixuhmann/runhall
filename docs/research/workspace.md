# Workspace boundaries, MCP and task ownership

Updated 25 December 2026 · Research recommendation. The founder established that connecting an account imports nothing. This note proposes how that rule works across tools.

## Where a workspace ends

One account may have several independent memberships. Read “company” throughout this note as the current team workspace. A private workspace has its own brain, agents, tools and cost ledger. A company agent cannot use another workspace’s memory or credentials, even when the person asking belongs to both. See the [isolation proposal](../architecture/README.md#workspace-isolation).

## Who can see a running agent?

Company agents start with a shared main thread. A restriction on an agent narrows who can read and join. That includes the live work, participant messages, relevant tool activity and outcomes. The agent maintainer configures its tools. Thread owners share requests. Only private sessions may use a personal account. Shared work uses [company connections](mcp-gateway.md#whose-account-does-the-tool-use) selected for the agent or inherited from workspace settings. An agent should show workspace-safe results and keep private account data outside that stream.

A spinoff carries the selected company message into a separate conversation. Hosted threads default to the permitted company audience. A personal subscription requires a private thread. After confirmed stop the owner can [publish a reviewed copy](thread-sharing.md). Choosing Only me before the first message makes the spinoff private to its creator and the responding agent. Keep that session isolated from shared context retrieval, company-facing run activity, notifications, skill improvement and subsequent public runs. A colleague should not see a title or a count revealing the thread exists. The owner can find it again in the agent’s private thread list. Treat visibility of an external action separately from visibility of a chat.

## Link one item or follow a conversation?

**Share one item by default.** Offer a separate action to follow future events on a specific workspace object. Both choices should say which project will receive information. An authorized external account may contain far more than a person intends to contribute.

[Google’s Gmail thread guide](https://developers.google.com/workspace/gmail/api/guides/threads) explains that a thread contains the messages in a conversation. [Retrieving a message](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get) has a narrower object boundary. Even one message can contain quoted history, attachments and personal signatures. Show the contributed passage and audience before sharing. Future replies are a separate subscription. On an explicitly followed conversation, retain the provider reference and only the permitted project material. Stop following without disabling unrelated jobs.

[Calendar free/busy](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) exposes busy intervals. Use that capability when the question is whether Tuesday works. The resulting proposal can say “Tuesday at 10 is free” without exposing personal titles, attendees or descriptions. Recheck before writing. A private event should not appear in workspace search or traces after this operation.

| Action                             | What becomes shared                                                | What stays outside                                                        |
| ---------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Connect a work or personal account | No source content                                                  | Account history, tokens and private metadata                              |
| Share one excerpt in a project     | Selected material where permitted, provenance and project decision | Other thread messages, attachments and future replies                     |
| Follow a workspace thread          | Permitted updates to that thread from activation onward            | Prior mailbox history and other conversations                             |
| Run a private availability lookup  | The proposed slot if used for workspace work                       | Underlying events and busy reasons                                        |
| Ask the company brain              | The workspace question and resulting answer in that thread         | Other people’s private sessions and unrelated tool results                |
| Revoke access to an origin         | A visible gap where evidence is unavailable                        | Restricted passages, derived snippets and results in future agent context |

A workspace member’s authorization to read something is insufficient evidence of their right to redistribute it. [Google’s API terms, section 5](https://developers.google.com/terms) restrict permanent copying outside applicable permissions. [Workspace’s additional policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy) restricts transfers and general model improvement. Store company-authored decisions independently. Link to external evidence, retain copies only where permitted, and never use private or restricted traces as general skill-training material. Review the intended OAuth scopes, disclosures, retention and processing arrangements with each provider before production.

## User-configured MCP

The [workspace gateway](mcp-gateway.md#whose-account-does-the-tool-use) serves all tool connections. Separate incoming client authorization from downstream grants for users and agents. A harness may search the workspace without gaining access to anyone else’s provider accounts.

1. **Connection.** Let a user add a remote server URL and complete the appropriate authorization flow. Prefer [Streamable HTTP](https://modelcontextprotocol.io/specification/latest/basic/transports) for web deployments. Local stdio runs a process on its host. Treat that as a deliberate installation by an operator or a future personal client.
2. **Discovery.** Fetch the authorized [tool list](https://modelcontextprotocol.io/specification/latest/server/tools) including pagination. Store the server identity, selected tool, input schema and expected result fields. Refresh on a change notice or reconnect. Tool names can collide across servers and available tools can vary by identity.
3. **Consent and autonomy.** The [MCP specification](https://modelcontextprotocol.io/specification/2026-07-28) calls for explicit consent before tool invocation and sharing user data. The tools guidance recommends human control and confirmation. Make any unattended authorization specific about tool, purpose, input, audience and duration, and revocable. Check whether each host and server permits that standing grant. If it requires an interactive step, surface it. An account login alone never grants unattended use. Business approval rules remain optional.
4. **Operation.** Pass the reference supplied by the workspace, such as a transcript link. Accept only the mapped output fields. A server that can only list an entire personal archive cannot satisfy this use case. An error result over a successful HTTP response still fails the step. Never replay a write solely because its reply was lost.
5. **Isolation.** Keep client credentials distinct from incoming agent credentials. Respect token audiences and [MCP security guidance](https://modelcontextprotocol.io/specification/latest/basic/security_best_practices). Treat text returned by a tool as source material. It cannot grant capabilities or redefine the job.
6. **Portability.** Export a symbolic tool requirement and schema expectations. On a new deployment, bind the job to a compatible authorized server and check an example response before enabling it.

**Acceptance exercise.** Give two servers different names and parameter shapes for reading a linked document. Bind each in turn to the same workflow through configuration. Reconnect under a narrower identity, remove the selected tool, return summary-only content and revoke the connection mid-run. In every case, check which data was retained and whether a second side effect occurred. No product-specific adapter should be necessary.

## How should an issue appear in the workspace?

[Linear](https://linear.app/docs/creating-issues) uses an issue as the unit of work. Its [board and list layouts](https://linear.app/docs/board-layout) offer two ways to inspect the same work, and [issue relations](https://linear.app/docs/issue-relations) distinguish a blocker from a related item. [GitHub Issues](https://docs.github.com/en/issues/tracking-your-work-with-issues/learning-about-issues/about-issues) keeps planning, discussion and tracking together.

For Runhall, give the issue one stable link in the company brain. Show fields on the card, discussion and sources on the issue page, and a citation in an agent answer. Keep an inbox choice independent of that record. For example, BIL-42 blocks BIL-43. GitHub #482 supplies evidence for BIL-42. Choosing a release date in the inbox cannot establish that checkout retries work in production.

## Which system owns a task?

Use one workspace commitment with linked external work. Assign authority by field. A task represents a promise. A GitHub issue represents one part of fulfilling it.

- The workspace owns the accountable person, delegation, due date, decision and definition of done. The board is a view of that commitment.
- GitHub owns issue state and reason, pull request state, merged commit and test results. Preserve original IDs across changes to names and titles.
- A project can explicitly map “complete this issue” to closure as completed. “Notify the customer after release” also requires a deployment result and a communication receipt. GitHub [may close issues on merge into the default branch](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue). Its [issue API](https://docs.github.com/en/rest/issues/issues) distinguishes reasons including completed and not planned.
- On [out-of-order webhooks](https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/troubleshooting-webhooks), reconcile current trusted state for the linked object. Deduplicate deliveries, retain the last observed revision and record the origin of outbound changes. Use a fresh version check for conflicting edits. A reopened issue can reopen a dependent step without erasing a sent reply.
- Route genuine conflicts to the owner with both values and evidence. A routine provider update can complete autonomously. Agents may also flag a meaningful development even if nothing is blocked.

**Counterexample.** The board owner moves a pilot to Thursday while an engineer closes its issue as a duplicate. The pilot stays due Thursday. Link the replacement issue and continue tracking it. Replaying the first close event must not complete the pilot or send a customer message.
