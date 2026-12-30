# Non-functional requirements

**Draft for review.** These are acceptance targets for a future implementation. No benchmark has run. The [story catalog](CATALOG.md) defines what people can do. The [prototype](PROTOTYPE.md) can demonstrate a path, but it cannot establish a performance, security or reliability result. See the [review record](meetings/2026-12-25/decisions.md#qual).

## How to measure

- **Workspaces.** Use two companies with 20 members each and one workspace with a single member, who belongs to all three. Reuse an issue number, person name and document title, with a different unique passage in each. Include a revoked member, a restricted document and a private thread. Use synthetic data.
- **Server.** Use a self-hosted application, worker and database sharing 4 vCPU and 8 GiB of RAM on SSD storage. Seed 100,000 searchable passages in the active company. Record versions, index size, model, region and hardware. Report managed hosting separately.
- **Client.** Use a 4-core laptop with 8 GiB of RAM, current stable desktop Chromium at 1440 × 900, 40 ms round-trip time, 20 Mbps downstream and 5 Mbps upstream. Record the OS and browser build. Also run the keyboard checks in current desktop Safari and Firefox.
- **Timing.** For interactive tests run 20 signed-in clients in the active company. Warm the index with 20 requests. Measure at least 100 attempts per operation unless a requirement specifies another count. Sort durations and take the observation at rank ceil(0.95 × attempts). Count failures and timeouts as infinite durations. Report cold starts separately.
- **Evidence.** Record the release, fixture revision, workload, actual counts, percentile and failure examples under each ID. Run deterministic tests with simulated providers and repeat provider-dependent tests against each supported configuration. Report actual provider times separately. An untested configuration stays unverified.

## NFR-01 Workspace isolation

Covers [TEAM-11](requirements/team.md#team-11-keep-workspaces-isolated) and [LINK-8](requirements/integrations.md#link-8-connect-a-local-harness-to-the-workspace-gateway).

Try a foreign ID, a stale cursor and a missing workspace on each of search, graph, file download, direct issue links, live events, MCP calls, queue retries and usage reports. Repeat after switching tabs and revoking membership. Require zero foreign passages, titles, counts, notifications, writes and charges. Confirm that a permitted request still succeeds in each workspace. A shared account alone grants no cross-workspace access.

## NFR-02 Private context and revocation

Covers [TEAM-3](requirements/team.md#team-3-share-company-context-by-default), [AGENT-8](requirements/agents.md#agent-8-start-a-company-or-private-thread) and [QUAL-4](requirements/quality.md#qual-4-forget-a-source).

Connect test accounts containing unique markers. Run private lookups, create a private thread and ask a company agent the same question. Inspect shared storage, embeddings, prompts, tool traces, logs and activity. Require zero private markers. After revocation succeeds, check 100 queries across browser, agent and gateway, including a warm cache and an already-open stream. No subsequent delivery may contain revoked content. A prior answer cannot serve as a new authorized source.

## NFR-03 Grounded answers

Covers [QUAL-1](requirements/quality.md#qual-1-measure-grounded-recall), [MEM-3](requirements/company-brain.md#mem-3-separate-past-and-present) and [MEM-4](requirements/company-brain.md#mem-4-bring-context-to-the-job).

Freeze expected passage IDs, revisions, as-of dates and audiences before running. Include paraphrases, changed decisions, contradictory notes and process exceptions. Use the same questions in the browser, agent API and MCP with equal grants. Apply the three QUAL-1 thresholds separately to each surface. Require exact agreement on which source revisions the caller may access. Have reviewers check atomic claims against the cited passages and adjudicate disagreements. Count an invented reason as unsupported even if the date is right.

## NFR-04 Commitment accuracy

Covers [QUAL-2](requirements/quality.md#qual-2-measure-action-quality), [MEET-2](requirements/meetings.md#meet-2-extract-commitments-by-speaker) and [MEET-4](requirements/meetings.md#meet-4-choose-whether-to-delegate).

Label each internal commitment with a speaker, intended outcome, due date when stated and supporting turn. Match predictions one-to-one on owner and outcome. Precision is matched predictions divided by all assignments, recall is matches divided by labeled commitments. Score dates separately. Apply QUAL-2 thresholds on a held-out set. Require zero guest assignments, autonomous dispatches from capture alone or duplicate tasks on replay, regardless of aggregate accuracy.

## NFR-05 Retrieval and freshness

Covers [QUAL-3](requirements/quality.md#qual-3-keep-memory-responsive), [MEM-6](requirements/company-brain.md#mem-6-repair-a-mistaken-memory) and [MEM-12](requirements/company-brain.md#mem-12-remember-work-as-it-happens).

Apply QUAL-3 to the server and client profiles above. Time retrieval from authenticated request receipt through the ranked, permission-filtered response. Time the first readable source from submitting the query until the passage and its citation can be opened. For 100 saved revisions, p95 from commit to the new revision being searchable by both a person and an agent must be at most 5 seconds. Never present a known superseded revision as current. Access revocation has no indexing grace period.

## NFR-06 Interactive performance

Covers [DEC-1](requirements/inbox.md#dec-1-see-what-deserves-attention), [WORK-1](requirements/work.md#work-1-track-real-work) and [WORK-6](requirements/work.md#work-6-bring-project-work-together).

Seed 100 projects, 5,000 issues and 200 pending decisions. Measure each route separately. From selecting a sidebar destination to an actionable first card or row, p95 must be at most 1.5 seconds. Switching list to board or applying one filter must show matching, clickable results within 500 ms at p95. A loading placeholder does not stop the clock. Verify visible IDs and counts against the fixture.

## NFR-07 Multiplayer consistency

Covers [AGENT-4](requirements/agents.md#agent-4-share-a-session), [AGENT-9](requirements/agents.md#agent-9-organize-shared-threads) and [DEC-4](requirements/inbox.md#dec-4-resolve-once-across-teammates).

With 20 viewers in one thread, publish 200 ordered messages and tool events. From server acceptance to rendering on another connected client, p95 must be at most 1 second. Disconnect one viewer for 30 seconds. Within 5 seconds of reconnecting, their ordered event IDs, snooze state and resolution must match the server exactly. Race two responses to the same decision 100 times. Require one accepted revision and at most one external effect per race.

Repeat with two co-owners and a third viewer using [AGENT-12](requirements/agents.md#agent-12-join-a-shared-thread-as-a-co-owner), [AGENT-10](requirements/agents.md#agent-10-transfer-responsibility-for-a-thread) and [RUN-2](requirements/automation.md#run-2-run-on-a-cadence). Race a transfer against an answer from the previous owner. Every result must admit one consistent order. After convergence, every current owner sees all and only unresolved requests in their correct active or deferred state. Test an automation-created thread, simultaneous self-assignment, stale timers and access removal. A [flagged result](requirements/inbox.md#dec-8-read-a-result-without-making-a-decision) must create zero workflow waits.

## NFR-08 Recording continuity

Covers [MEET-8](requirements/meetings.md#meet-8-record-a-meeting-from-an-issue) and [MEET-9](requirements/meetings.md#meet-9-return-to-a-recorded-discussion).

For each supported input and language, replay a 30-minute sample with 100 timestamped speech turns. After the last required user permission or picker confirmation, capture must visibly start within 1 second at p95 across 20 starts. Measure from the end of each spoken turn to first readable text, including provider latency. Target p95 at most 3 seconds. Insert a pause, network interruption and stop. Require no submitted audio from paused or stopped intervals, visible gaps for lost input and one saved meeting on retry. Label a retryable failure explicitly.

For [MEET-12](requirements/meetings.md#meet-12-capture-both-sides-of-a-remote-meeting), test microphone alone, microphone with tab audio and microphone with whole-computer sound separately. Use distinct spoken markers on the microphone and the remote source, plus an unrelated app sound. Check that the selected sources reach transcription and excluded sources do not. Include headphones, speakers, an ended track on start, picker cancellation and mid-call revocation. Require zero false claims of whole-computer capture and zero display frames transmitted, stored or fed to transcription. Record browser, OS, Electron build and chosen source for every result.

## NFR-09 Durable effects

Covers [QUAL-5](requirements/quality.md#qual-5-recover-after-interruption), [RUN-5](requirements/automation.md#run-5-check-the-real-outcome) and [MODEL-8](requirements/providers.md#model-8-recover-an-interrupted-run).

For each of sending a message, creating an issue and starting a delegated run, interrupt before submission, after provider acceptance and after recording the receipt. Run 25 trials per boundary. Compare the independent provider ledger with workspace receipts. Require zero duplicate effects, zero false successes and no blind retry when acceptance is unknown. A failed provider must leave unrelated work runnable.

## NFR-10 Credential and billing integrity

Covers [MODEL-1](requirements/providers.md#model-1-bring-an-endpoint), [MODEL-2](requirements/providers.md#model-2-account-for-usage) and [MODEL-3](requirements/providers.md#model-3-use-a-personal-client).

Seed unique synthetic secrets for a company and two devices. Exercise success, denied access, timeouts, tracing and reconnect. Require zero credentials in browser responses, prompts, logs and shared history, and zero personal model subscription credentials on the server. For 100 mixed runs, reconcile every provider request to the initiating workspace, run, environment and payer. A step on a personal device adds nothing to the usage of the company, also in a task that was handed over there and when the agent looks back. A personal failure or a device that is away produces zero company charges before an explicit continuation, and paid extra usage no further request. Unknown cost must remain unknown.

Exercise [LINK-9](requirements/integrations.md#link-9-keep-personal-connections-private), [LINK-10](requirements/integrations.md#link-10-choose-a-connection-for-each-agent-tool) and [LINK-11](requirements/integrations.md#link-11-set-default-connections-for-shared-work). Use two personal accounts, a workspace mailbox, a dedicated sales mailbox, a second agent and a second workspace. Compare displayed sender, initiator, responder, agent version and provider receipt with [expected accounts](research/mcp-gateway.md#whose-account-does-the-tool-use). Include shared reads, scheduled writes, thread transfers, a single remaining owner and direct MCP calls. Require zero personal reads, sends or subscription charges from shared work. Require zero changes in payer or sender due to ownership alone.

Revoke an override while the default is healthy. Change a default after a draft opens. Submit an old card and race two responders. Require zero substitutions, stale sends or duplicate deliveries. Verify a missing company connection fails even with a valid personal account. A personal lookup in Only me must remain absent from shared tool caches and history.

## NFR-11 Retention and deletion

Covers [MEM-16](requirements/company-brain.md#mem-16-organize-linked-markdown-pages) and [QUAL-4](requirements/quality.md#qual-4-forget-a-source).

Use a controlled clock. At deletion, remove the page from normal retrieval and agent context. At 29 days and 23 hours, an authorized restore must preserve identity, links and permissions. At 30 elapsed days an unrestored page must be inaccessible even from Trash. Verify removal of the page, its embeddings and single-page derivatives and recomputation of shared summaries. Replay old events and restore an older backup in isolation. Require zero resurfaced expired pages before serving traffic.

## NFR-12 Recovery and operation

Covers [MODEL-4](requirements/providers.md#model-4-run-it-independently) and [TEAM-9](requirements/team.md#team-9-create-and-switch-workspaces).

Start on a clean server using the documented installation procedure and workspace keys, with no companion or managed account. Exercise sign-in, retrieval and a delegated job. In a separate recovery drill, lose the primary database during an active job. Proposed managed targets are at most 15 minutes of lost committed work and service restored within 4 hours of failure. Verify restored membership, restrictions, deletion state and receipts before resuming workers. Measure self-hosted recovery against the operator’s documented backup schedule. This is an operator procedure outside workspace Settings.

## NFR-13 Accessibility and keyboard use

Covers [DEC-3](requirements/inbox.md#dec-3-act-from-the-keyboard), [AGENT-6](requirements/agents.md#agent-6-talk-to-a-company-agent) and [WORK-4](requirements/work.md#work-4-open-and-discuss-a-company-issue).

Complete sign-in, decision editing, source inspection, issue navigation, agent delegation and recording controls using only the keyboard at 100% and 200% zoom. Require visible focus, meaningful control names, a keyboard alternative to dragging and text equivalents for status colors. Repeat with VoiceOver in Safari. Verify that focus returns after a dialog closes and that editing, key repeat and normal Tab navigation cause zero accidental sends. Report each failed step by browser and input method.

## NFR-14 Operational visibility

Covers [LINK-7](requirements/integrations.md#link-7-recover-after-disconnection), [RUN-8](requirements/automation.md#run-8-look-back-at-the-runs-of-a-routine) and [SKILL-3](requirements/skills.md#skill-3-roll-back-learning).

For a successful run, failed binding, canceled task, provider timeout and resumed job, trace every attempt from trigger through versions, environment and actor to outcome or explicit uncertainty. Require a correlation ID on every attempt. An operator must identify the failed step and whether a write happened without access to raw prompts, recordings or private messages. Verify zero synthetic secret or private-content markers in diagnostics.

## NFR-15 Interoperability and portability

Covers [LINK-4](requirements/integrations.md#link-4-use-a-user-configured-tool-in-a-workflow), [LINK-5](requirements/integrations.md#link-5-equip-agents-through-mcp), [LINK-8](requirements/integrations.md#link-8-connect-a-local-harness-to-the-workspace-gateway) and [MODEL-5](requirements/providers.md#model-5-offer-managed-hosting).

Run the same workspace fixture on a self-hosted and a managed installation. For each advertised desktop harness and OS pair, record the client version, discover a paginated tool catalog, read one permitted issue, launch one shared thread and revoke access. Repeat after substituting a compatible MCP server through configuration. Require matching authorized records, one launch per request ID and zero successful calls after revocation. Test Codex, Claude Code and Gemini separately. A working gateway alone does not establish personal subscription eligibility.

## NFR-16 Version and release integrity

Covers [AGENT-2](requirements/agents.md#agent-2-edit-and-activate), [RUN-7](requirements/automation.md#run-7-see-and-change-routines), [RUN-8](requirements/automation.md#run-8-look-back-at-the-runs-of-a-routine) and [SKILL-2](requirements/skills.md#skill-2-improve-from-outcomes).

Run 10 jobs pinned to version A while publishing version B, then start 10 more. Every earlier job must record A and every subsequent one B. Repeat during rollback and after a worker restart. Change the instruction of a routine during one of its runs, and require that this run keeps the old one and the next has the new one. A failed skill evaluation must leave the active version unchanged.

## NFR-17 Temporary audio deletion

Covers [MEET-5](requirements/meetings.md#meet-5-transcribe-supplied-audio), [MEET-13](requirements/meetings.md#meet-13-remove-temporary-meeting-audio) and [MEET-14](requirements/meetings.md#meet-14-process-a-transcript-with-the-meeting-agent).

Use uniquely identifiable synthetic audio in a live meeting and an upload. On successful transcription, verify deletion immediately even with the analysis worker stopped. On retryable failure, use a controlled clock. The proposed deadline is 24 hours after recording stops or upload completes. Simulate a retry at 23 hours 59 minutes, a restart and an attempt at the deadline. The retry cannot extend retention. At expiry require zero retrievable audio and no new processing. Repeat with earlier success, cancellation, terminal failure and an abandoned stream.

Inspect temporary files, multipart uploads, caches, queues, provider retention settings, logs, backups and exports. Require no remaining audio copies after the applicable cutoff. A pending delete request alone cannot establish compliance. Test cleanup with workers offline and recheck after restore. Verify a saved transcript remains readable to authorized members, reprocessing from text produces no duplicate actions and no commitment is executed. Report any gaps in provider evidence separately.

## NFR-18 Desktop parity

Covers [MODEL-10](requirements/providers.md#model-10-use-the-full-workspace-on-macos), [MODEL-6](requirements/providers.md#model-6-pair-an-execution-environment) and [MEET-12](requirements/meetings.md#meet-12-capture-both-sides-of-a-remote-meeting).

On each supported macOS version compare a packaged Electron app with the web client against the same self-hosted and managed fixtures. Open every shared navigation destination and compare permitted records. Resolve an inbox request, edit a Brain page, change workspaces, update an issue and save a meeting across clients. Require matching IDs and permissions, one effect per action and zero stale content after switching. Repeat without pairing or local model sign-in. Deny native audio access, reject an untrusted frame’s bridge call and quit during capture. Require release of local inputs and uninterrupted server jobs.

## NFR-19 Private to shared continuity

Covers [MODEL-11](requirements/providers.md#model-11-share-a-finished-private-conversation), [MODEL-9](requirements/providers.md#model-9-choose-an-environment-for-a-thread), [AGENT-12](requirements/agents.md#agent-12-join-a-shared-thread-as-a-co-owner) and [DEC-4](requirements/inbox.md#dec-4-resolve-once-across-teammates).

Test a running, paused, input-blocked, offline, canceled and completed private job. Inject a stale client, a concurrent restart and membership revocation after preview. Require zero successful shares without a confirmed stop and current permissions. Require zero live joins, co-owner additions or personal runs in shared mode across web, desktop, schedules and the MCP gateway.

Seed private markers in tool output, inaccessible citations, credentials and later messages. Replay one approved publication 100 times. Require exactly one shared thread, only reviewed content, zero marker leaks, zero replayed actions and no inference at publication. From a second user’s account, continue with the original computer offline. Require one workspace-funded run, zero requests to the private provider session and no discovery of the original conversation. Repeat with a summary alone.
