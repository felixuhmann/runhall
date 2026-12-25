# Prototype coverage

[Editable FigCraft file](../design/Runhall.figcraft) · [Offline walkthrough](../design/Runhall.html) · [Full catalog](CATALOG.md)

The 122 draft stories below reference 240 prototype views across 15 areas. The links show examples or the closest related view. Coverage limits identify new requirements beyond the walkthrough. Runtime behavior and [non-functional targets](NON_FUNCTIONAL.md) need separate verification.

## Find requirements by prototype area

| FigCraft area          | What to review                                                    | Starting stories                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Quality checks                                                                                                                                                                                      |
| ---------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decisions              | Resolve shared requests and read flagged results                  | [DEC-1](requirements/inbox.md#dec-1-see-what-deserves-attention), [DEC-7](requirements/inbox.md#dec-7-answer-the-same-request-from-either-surface), [AGENT-10](requirements/agents.md#agent-10-transfer-responsibility-for-a-thread), [DEC-8](requirements/inbox.md#dec-8-read-a-result-without-making-a-decision)                                                                                                                                                                                                                                  | [NFR-07](NON_FUNCTIONAL.md#nfr-07-multiplayer-consistency), [NFR-13](NON_FUNCTIONAL.md#nfr-13-accessibility-and-keyboard-use)                                                                       |
| Company brain          | Edit a page, check a citation and recover deleted knowledge       | [MEM-13](requirements/company-brain.md#mem-13-ask-the-brain-in-conversation), [MEM-16](requirements/company-brain.md#mem-16-organize-linked-markdown-pages), [MEM-17](requirements/company-brain.md#mem-17-recover-a-deleted-page)                                                                                                                                                                                                                                                                                                                  | [NFR-03](NON_FUNCTIONAL.md#nfr-03-grounded-answers), [NFR-05](NON_FUNCTIONAL.md#nfr-05-retrieval-and-freshness), [NFR-11](NON_FUNCTIONAL.md#nfr-11-retention-and-deletion)                          |
| Projects               | Create a project, link resources and inspect milestones           | [WORK-6](requirements/work.md#work-6-bring-project-work-together), [WORK-7](requirements/work.md#work-7-create-a-project-with-a-brain-home), [WORK-8](requirements/work.md#work-8-review-progress-across-projects)                                                                                                                                                                                                                                                                                                                                  | [NFR-02](NON_FUNCTIONAL.md#nfr-02-private-context-and-revocation), [NFR-06](NON_FUNCTIONAL.md#nfr-06-interactive-performance)                                                                       |
| Issues                 | Group, filter, discuss and delegate the same issue                | [WORK-5](requirements/work.md#work-5-delegate-with-an-agent-mention), [WORK-9](requirements/work.md#work-9-organize-issues-across-projects), [WORK-10](requirements/work.md#work-10-filter-and-group-the-issue-view), [WORK-11](requirements/work.md#work-11-update-an-issue-in-context)                                                                                                                                                                                                                                                            | [NFR-06](NON_FUNCTIONAL.md#nfr-06-interactive-performance), [NFR-13](NON_FUNCTIONAL.md#nfr-13-accessibility-and-keyboard-use)                                                                       |
| Meetings               | Record, identify speakers and capture commitments                 | [MEET-2](requirements/meetings.md#meet-2-extract-commitments-by-speaker), [MEET-4](requirements/meetings.md#meet-4-choose-whether-to-delegate), [MEET-8](requirements/meetings.md#meet-8-record-a-meeting-from-an-issue), [MEET-11](requirements/meetings.md#meet-11-start-recording-without-an-issue), [MEET-12](requirements/meetings.md#meet-12-capture-both-sides-of-a-remote-meeting)                                                                                                                                                          | [NFR-04](NON_FUNCTIONAL.md#nfr-04-commitment-accuracy), [NFR-08](NON_FUNCTIONAL.md#nfr-08-recording-continuity), [NFR-17](NON_FUNCTIONAL.md#nfr-17-temporary-audio-deletion)                        |
| Agents and threads     | Create an agent, join or restrict work, transfer responsibility   | [AGENT-1](requirements/agents.md#agent-1-describe-a-job), [AGENT-8](requirements/agents.md#agent-8-start-a-company-or-private-thread), [AGENT-10](requirements/agents.md#agent-10-transfer-responsibility-for-a-thread), [AGENT-11](requirements/agents.md#agent-11-limit-access-to-an-agent), [AGENT-12](requirements/agents.md#agent-12-join-a-shared-thread-as-a-co-owner)                                                                                                                                                                       | [NFR-02](NON_FUNCTIONAL.md#nfr-02-private-context-and-revocation), [NFR-07](NON_FUNCTIONAL.md#nfr-07-multiplayer-consistency)                                                                       |
| Execution environments | Choose the host, track cost and resume interrupted work           | [MODEL-7](requirements/providers.md#model-7-choose-where-an-agent-runs), [MODEL-8](requirements/providers.md#model-8-recover-an-interrupted-run), [MODEL-9](requirements/providers.md#model-9-choose-an-environment-for-a-thread), [MODEL-11](requirements/providers.md#model-11-share-a-finished-private-conversation), [MODEL-11](requirements/providers.md#model-11-share-a-finished-private-conversation)                                                                                                                                       | [NFR-09](NON_FUNCTIONAL.md#nfr-09-durable-effects), [NFR-10](NON_FUNCTIONAL.md#nfr-10-credential-and-billing-integrity), [NFR-19](NON_FUNCTIONAL.md#nfr-19-private-to-shared-continuity)            |
| Desktop companion      | Use the full Mac app, pair a device and authorize a harness       | [MODEL-3](requirements/providers.md#model-3-use-a-personal-client), [MODEL-6](requirements/providers.md#model-6-pair-an-execution-environment), [LINK-8](requirements/integrations.md#link-8-connect-a-local-harness-to-the-workspace-gateway), [MODEL-10](requirements/providers.md#model-10-use-the-full-workspace-on-macos)                                                                                                                                                                                                                      | [NFR-10](NON_FUNCTIONAL.md#nfr-10-credential-and-billing-integrity), [NFR-15](NON_FUNCTIONAL.md#nfr-15-interoperability-and-portability), [NFR-18](NON_FUNCTIONAL.md#nfr-18-desktop-parity)         |
| Automations            | Run on a schedule or event, test the graph and inspect a receipt  | [RUN-2](requirements/automation.md#run-2-run-on-a-cadence), [RUN-3](requirements/automation.md#run-3-react-to-signals), [RUN-7](requirements/automation.md#run-7-edit-a-workflow-on-a-canvas), [RUN-8](requirements/automation.md#run-8-trace-a-test-and-inspect-past-runs)                                                                                                                                                                                                                                                                         | [NFR-09](NON_FUNCTIONAL.md#nfr-09-durable-effects), [NFR-16](NON_FUNCTIONAL.md#nfr-16-version-and-release-integrity)                                                                                |
| CRM and sales          | Follow a customer from contact to deal                            | [BIZ-1](requirements/business.md#biz-1-maintain-a-lightweight-crm), [BIZ-9](requirements/business.md#biz-9-browse-companies-and-contacts), [BIZ-10](requirements/business.md#biz-10-manage-deals-in-a-sales-table)                                                                                                                                                                                                                                                                                                                                  | [NFR-01](NON_FUNCTIONAL.md#nfr-01-workspace-isolation), [NFR-09](NON_FUNCTIONAL.md#nfr-09-durable-effects)                                                                                          |
| Company operations     | Review calendars, delivery, strategy and other business templates | [WORK-2](requirements/work.md#work-2-plan-time), [BIZ-3](requirements/business.md#biz-3-publish-from-real-work), [BIZ-4](requirements/business.md#biz-4-review-strategy), [BIZ-6](requirements/business.md#biz-6-spot-delivery-drift)                                                                                                                                                                                                                                                                                                               | [NFR-09](NON_FUNCTIONAL.md#nfr-09-durable-effects), [NFR-14](NON_FUNCTIONAL.md#nfr-14-operational-visibility)                                                                                       |
| Workspaces             | Switch companies, open private work and check isolation           | [TEAM-9](requirements/team.md#team-9-create-and-switch-workspaces), [TEAM-10](requirements/team.md#team-10-create-a-private-workspace), [TEAM-11](requirements/team.md#team-11-keep-workspaces-isolated)                                                                                                                                                                                                                                                                                                                                            | [NFR-01](NON_FUNCTIONAL.md#nfr-01-workspace-isolation), [NFR-02](NON_FUNCTIONAL.md#nfr-02-private-context-and-revocation)                                                                           |
| Company and teammates  | Set up the workspace, invite people and remove access             | [TEAM-7](requirements/team.md#team-7-manage-teammates-and-invitations), [TEAM-8](requirements/team.md#team-8-remove-a-teammate-and-reassign-work), [TEAM-12](requirements/team.md#team-12-complete-first-run-setup)                                                                                                                                                                                                                                                                                                                                 | [NFR-02](NON_FUNCTIONAL.md#nfr-02-private-context-and-revocation), [NFR-12](NON_FUNCTIONAL.md#nfr-12-recovery-and-operation)                                                                        |
| Connections and skills | Configure a tool, reconnect it and review a skill version         | [LINK-5](requirements/integrations.md#link-5-equip-agents-through-mcp), [LINK-7](requirements/integrations.md#link-7-recover-after-disconnection), [SKILL-2](requirements/skills.md#skill-2-improve-from-outcomes), [SKILL-3](requirements/skills.md#skill-3-roll-back-learning), [LINK-9](requirements/integrations.md#link-9-keep-personal-connections-private), [LINK-10](requirements/integrations.md#link-10-choose-a-connection-for-each-agent-tool), [LINK-11](requirements/integrations.md#link-11-set-default-connections-for-shared-work) | [NFR-14](NON_FUNCTIONAL.md#nfr-14-operational-visibility), [NFR-16](NON_FUNCTIONAL.md#nfr-16-version-and-release-integrity), [NFR-10](NON_FUNCTIONAL.md#nfr-10-credential-and-billing-integrity)    |
| Administration         | Test an inference endpoint and account for usage                  | [MODEL-1](requirements/providers.md#model-1-bring-an-endpoint), [MODEL-2](requirements/providers.md#model-2-account-for-usage), [MODEL-4](requirements/providers.md#model-4-run-it-independently)                                                                                                                                                                                                                                                                                                                                                   | [NFR-10](NON_FUNCTIONAL.md#nfr-10-credential-and-billing-integrity), [NFR-12](NON_FUNCTIONAL.md#nfr-12-recovery-and-operation), [NFR-15](NON_FUNCTIONAL.md#nfr-15-interoperability-and-portability) |

## Start here

- **Review a project from the sidebar** — [001 · Inbox](../design/Runhall.html#s0) → [142 · Projects](../design/Runhall.html#s159) → [249 · Northstar · Project](../design/Runhall.html#s1559) → [249 · Northstar · Updates](../design/Runhall.html#s1854) → [249 · Northstar · Pages](../design/Runhall.html#s1853) → [249 · Northstar · List](../design/Runhall.html#s1852) → [038 · PIL-90 · Pilot checklist](../design/Runhall.html#s340) → [249 · Northstar · Project](../design/Runhall.html#s1559)
- **Start a new internal project** — [142 · Projects](../design/Runhall.html#s159) → [142 · New project](../design/Runhall.html#s1851) → [249 · Mobile launch · Project](../design/Runhall.html#s1861) → [142 · Projects · Created](../design/Runhall.html#s1850)
- **Find a project at risk** — [142 · Projects](../design/Runhall.html#s159) → [142 · Projects · At risk](../design/Runhall.html#s1849) → [249 · Billing v2 · Project](../design/Runhall.html#s1562) → [249 · Billing v2 · List](../design/Runhall.html#s1855) → [035 · Board · By status · Billing v2](../design/Runhall.html#s1573) → [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350)
- **Group the board by project** — [001 · Inbox](../design/Runhall.html#s0) → [035 · Issue board](../design/Runhall.html#s9) → [035 · Group by · Issue board](../design/Runhall.html#s1569) → [035 · Board · By project](../design/Runhall.html#s1585) → [036 · List · By project](../design/Runhall.html#s1620) → [036 · Group by · List · By project](../design/Runhall.html#s1622) → [036 · Issue list](../design/Runhall.html#s152)
- **Filter both layouts to one project** — [035 · Issue board](../design/Runhall.html#s9) → [035 · Filter · Issue board](../design/Runhall.html#s1568) → [035 · Board · By status · Northstar](../design/Runhall.html#s1570) → [036 · List · By status · Northstar](../design/Runhall.html#s1605) → [036 · Issue list](../design/Runhall.html#s152)
- **Change priority and browse adjacent issues** — [035 · Issue board](../design/Runhall.html#s9) → [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350) → [239 · BIL-42 · Priority](../design/Runhall.html#s1875) → [038 · BIL-42 · Medium priority](../design/Runhall.html#s1874) → [038 · PIL-89 · Northstar kickoff](../design/Runhall.html#s355) → [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350)
- **Open the project from a customer** — [124 · CRM · Companies](../design/Runhall.html#s173) → [126 · Northstar](../design/Runhall.html#s174) → [249 · Northstar · Project](../design/Runhall.html#s1559) → [249 · Northstar · List](../design/Runhall.html#s1852) → [038 · PIL-90 · Pilot checklist](../design/Runhall.html#s340) → [249 · Northstar · Project](../design/Runhall.html#s1559)
- **Link an existing page to a project** — [001 · Inbox](../design/Runhall.html#s0) → [142 · Projects](../design/Runhall.html#s159) → [249 · Northstar · Project](../design/Runhall.html#s1559) → [249 · Northstar · Link a page](../design/Runhall.html#s1560) → [249 · Northstar · Page linked](../design/Runhall.html#s1561) → [017 · Finance handbook](../design/Runhall.html#s1496)
- **Find projects in another workspace** — [157 · Switch workspace · Forma Labs](../design/Runhall.html#s548) → [159 · Personal · Inbox](../design/Runhall.html#s559) → [250 · Personal · Projects](../design/Runhall.html#s1867) → [250 · Personal · Studio booking](../design/Runhall.html#s1868) → [163 · Personal · Choose a studio date](../design/Runhall.html#s563)

- **Edit the home page and follow a new link** — [017 · Company brain · Home](../design/Runhall.html#s24) → [248 · Edit Home](../design/Runhall.html#s1501) → [017 · Home · Refunds linked](../design/Runhall.html#s1499) → [017 · Refunds](../design/Runhall.html#s1498)
- **Create a linked page** — [017 · Company brain · Home](../design/Runhall.html#s24) → [248 · New linked page](../design/Runhall.html#s1503) → [017 · Refunds](../design/Runhall.html#s1498) → [017 · Home · Refunds linked](../design/Runhall.html#s1499)
- **Change who can read a document** — [017 · Company brain · Home](../design/Runhall.html#s24) → [017 · Finance handbook](../design/Runhall.html#s1496) → [221 · Page access](../design/Runhall.html#s215) → [017 · Finance handbook · Restricted](../design/Runhall.html#s216) → [221 · Finance handbook · Selected readers](../design/Runhall.html#s1511) → [017 · Finance handbook · Shared](../design/Runhall.html#s217)
- **Restore a page from Trash** — [017 · Company brain · Home](../design/Runhall.html#s24) → [017 · Finance handbook](../design/Runhall.html#s1496) → [017 · Finance handbook · Options](../design/Runhall.html#s218) → [017 · Home · Page moved to Trash](../design/Runhall.html#s1500) → [219 · Trash](../design/Runhall.html#s213) → [219 · Trash · Restored](../design/Runhall.html#s219) → [017 · Finance handbook](../design/Runhall.html#s1496)
- **Set an agent’s page access** — [069 · Cleo · Main thread](../design/Runhall.html#s28) → [070 · Cleo · Agent options](../design/Runhall.html#s36) → [071 · Cleo · settings](../design/Runhall.html#s44) → [071 · Cleo · Page access](../design/Runhall.html#s1523) → [071 · Cleo · All permitted pages](../design/Runhall.html#s1522) → [071 · Cleo · All permitted pages · saved](../design/Runhall.html#s1528)
- **Record first and match the issue after saving** — [045 · Notetaker](../design/Runhall.html#s125) → [048 · Live transcript · New meeting · 00:08](../design/Runhall.html#s1487) → [049 · Live transcript · New meeting · 00:13](../design/Runhall.html#s1490) → [050 · Live transcript · New meeting · 00:18](../design/Runhall.html#s1493) → [052 · Saved meeting · New meeting · 00:18](../design/Runhall.html#s1495) → [038 · BIL-42 · Checkout retries · Meeting transcript · 00:18](../design/Runhall.html#s404)
- **Pause and save a short meeting** — [045 · Notetaker](../design/Runhall.html#s125) → [048 · Live transcript · New meeting · 00:08](../design/Runhall.html#s1487) → [051 · Paused recording · New meeting · 00:08](../design/Runhall.html#s1488) → [052 · Saved meeting · New meeting · 00:08](../design/Runhall.html#s1489)
- **Inspect an internal project** — [017 · Company brain · Home](../design/Runhall.html#s24) → [142 · Projects](../design/Runhall.html#s159) → [249 · Billing v2 · Project](../design/Runhall.html#s1562) → [028 · Billing release brief](../design/Runhall.html#s113)
- **Move a decision to this afternoon** — [001 · Inbox](../design/Runhall.html#s0) → [012 · When should this return?](../design/Runhall.html#s142) → [008 · Later](../design/Runhall.html#s12)
- **Change inbox shortcuts** — [001 · Inbox](../design/Runhall.html#s0) → [010 · Inbox menu](../design/Runhall.html#s139) → [015 · Keyboard shortcuts](../design/Runhall.html#s148) → [015 · Keyboard shortcuts off](../design/Runhall.html#s149) → [001 · Inbox](../design/Runhall.html#s0)
- **Set up the initial workspace** — [180 · Create a company](../design/Runhall.html#s57) → [181 · Welcome to Forma Labs](../design/Runhall.html#s58) → [016 · You’re all caught up](../design/Runhall.html#s151)

- **Work through the oldest decision first** — [001 · Inbox](../design/Runhall.html#s0) → [002 · Steer the draft](../design/Runhall.html#s1) → [001 · Revised reply](../design/Runhall.html#s2) → [007 · Result · Reply sent to Ren Park](../design/Runhall.html#s3) → [007 · Result · Release moved to Thursday](../design/Runhall.html#s18) → [007 · Result · June is preparing the checklist](../design/Runhall.html#s20) → [007 · Result · Marked as read](../design/Runhall.html#s21)
- **Suggest a change by voice** — [001 · Inbox](../design/Runhall.html#s0) → [002 · Voice edit · Sample](../design/Runhall.html#s1437) → [002 · Steer the draft](../design/Runhall.html#s1) → [001 · Revised reply](../design/Runhall.html#s2)
- **Return to the thread behind a decision** — [001 · Inbox](../design/Runhall.html#s0) → [010 · Up next · Inbox](../design/Runhall.html#s1438) → [069 · Atlas · Main thread](../design/Runhall.html#s30) → [004 · Release choice](../design/Runhall.html#s5) → [069 · Atlas · Main thread](../design/Runhall.html#s30)
- **Filter teammates by role** — [001 · Inbox](../design/Runhall.html#s0) → [183 · Teammates](../design/Runhall.html#s61) → [188 · Teammates · Filter](../design/Runhall.html#s69) → [183 · Teammates · Admins](../design/Runhall.html#s1033) → [183 · Teammates](../design/Runhall.html#s61)
- **Choose a model for a message** — [073 · Cleo · Northstar kickoff](../design/Runhall.html#s81) → [070 · Cleo · Northstar kickoff · Choose model](../design/Runhall.html#s1354) → [073 · Cleo · Northstar kickoff · GPT-5](../design/Runhall.html#s1353) → [070 · Cleo · Northstar kickoff · GPT-5 · Change model](../design/Runhall.html#s1469) → [073 · Cleo · Northstar kickoff](../design/Runhall.html#s81)
- **Run an automation on your own computer** — [107 · Automations](../design/Runhall.html#s163) → [111 · New automation](../design/Runhall.html#s267) → [111 · Choose device · Company server](../design/Runhall.html#s1428) → [111 · New automation · Mira’s MacBook](../design/Runhall.html#s1425) → [113 · Preview workflow · Mira’s MacBook](../design/Runhall.html#s1426) → [109 · Warm lead follow-up · Mira’s MacBook](../design/Runhall.html#s1424) → [117 · Review leads · Mira’s MacBook](../design/Runhall.html#s1433) → [095 · Execution · Mira’s MacBook](../design/Runhall.html#s1434)
- **Filter workflows by device** — [107 · Automations](../design/Runhall.html#s163) → [107 · Automations · Filter by device](../design/Runhall.html#s1418) → [107 · Automations · Mira’s MacBook](../design/Runhall.html#s1417) → [110 · Launch digest · Workflow](../design/Runhall.html#s317)
- **Configure a skill and review the new version** — [195 · Connections](../design/Runhall.html#s11) → [212 · Skills](../design/Runhall.html#s191) → [237 · Meeting actions · Configure](../design/Runhall.html#s233) → [237 · Meeting actions · Edit instructions](../design/Runhall.html#s1443) → [237 · Meeting actions · Agent access](../design/Runhall.html#s1444) → [238 · Meeting actions · Review edits](../design/Runhall.html#s234) → [237 · Meeting actions · Saved](../design/Runhall.html#s1445) → [212 · Skills](../design/Runhall.html#s191)
- **Find a replacement time privately** — [195 · Connections](../design/Runhall.html#s11) → [205 · Google Calendar](../design/Runhall.html#s205) → [220 · Google Calendar · Find another time](../design/Runhall.html#s214) → [139 · Move Tuesday’s kickoff](../design/Runhall.html#s157)
- **Explore workspace settings** — [179 · Settings · General](../design/Runhall.html#s56) → [226 · Models and spending](../design/Runhall.html#s220) → [179 · Settings · General](../design/Runhall.html#s56)
- **Enable Gemini in the desktop app** — [080 · Execution environments](../design/Runhall.html#s615) → [085 · Environment · Mira’s MacBook · Device](../design/Runhall.html#s685) → [100 · Companion · Mira’s MacBook · Connected](../design/Runhall.html#s677) → [097 · Desktop · Mira’s MacBook · Harnesses](../design/Runhall.html#s1016) → [098 · Desktop · Gemini · Access](../design/Runhall.html#s1446) → [098 · Desktop · Gemini · Confirm](../design/Runhall.html#s1447) → [097 · Desktop · Mira’s MacBook · Gemini](../design/Runhall.html#s1448) → [245 · Desktop · Gemini · Activity](../design/Runhall.html#s1450) → [097 · Desktop · Mira’s MacBook · Gemini removed](../design/Runhall.html#s1449)
- **Connect and revoke Codex on desktop** — [100 · Companion · Mira’s MacBook · Connected](../design/Runhall.html#s677) → [097 · Desktop · Mira’s MacBook · Harnesses](../design/Runhall.html#s1016) → [098 · Desktop · Codex · Access](../design/Runhall.html#s1019) → [098 · Desktop · Codex · Confirm](../design/Runhall.html#s1020) → [097 · Desktop · Mira’s MacBook · Codex](../design/Runhall.html#s1017) → [245 · Desktop · Codex · Activity](../design/Runhall.html#s1028) → [097 · Desktop · Mira’s MacBook · Codex removed](../design/Runhall.html#s1018)
- **Trace a Claude Code request** — [100 · Companion · Mira’s MacBook · Connected](../design/Runhall.html#s677) → [097 · Desktop · Mira’s MacBook · Harnesses](../design/Runhall.html#s1016) → [098 · Desktop · Claude Code · Access](../design/Runhall.html#s1021) → [098 · Desktop · Claude Code · Confirm](../design/Runhall.html#s1022) → [097 · Desktop · Mira’s MacBook · Claude Code](../design/Runhall.html#s1023) → [245 · Desktop · Claude Code · Activity](../design/Runhall.html#s1029) → [241 · BIL-42 · Atlas · Working](../design/Runhall.html#s802)
- **Inspect workspace tools from a device** — [080 · Execution environments](../design/Runhall.html#s615) → [085 · Environment · Mira’s MacBook · Device](../design/Runhall.html#s685) → [244 · Gateway tools · Runhall](../design/Runhall.html#s1025) → [247 · Ask the brain](../design/Runhall.html#s1486)

- **Snooze for everyone and wake as Ana** — [069 · Cleo · Main thread](../design/Runhall.html#s28) → [242 · Cleo · Northstar kickoff · Organize](../design/Runhall.html#s913) → [243 · Cleo · Northstar kickoff · Snooze for 1 hour](../design/Runhall.html#s914) → [243 · Ana · Northstar kickoff · Snooze for 1 hour](../design/Runhall.html#s915) → [073 · Cleo · Ana’s view](../design/Runhall.html#s82) → [073 · Cleo · Northstar kickoff](../design/Runhall.html#s81)
- **Settle and reopen a thread** — [073 · Cleo · Northstar kickoff](../design/Runhall.html#s81) → [243 · Cleo · Northstar kickoff · Settle thread](../design/Runhall.html#s918) → [073 · Cleo · Northstar kickoff](../design/Runhall.html#s81)
- **Start a private thread on your computer** — [069 · Cleo · Main thread](../design/Runhall.html#s28) → [072 · Cleo · New thread](../design/Runhall.html#s80) → [072 · Cleo · New thread · Select host](../design/Runhall.html#s928) → [072 · Cleo · Only me · Mira’s MacBook](../design/Runhall.html#s933) → [073 · Cleo · Northstar kickoff · Private on MacBook](../design/Runhall.html#s934)
- **Superseded example — share a local thread and check where Ana’s replies run** — [069 · Cleo · Main thread](../design/Runhall.html#s28) → [072 · Cleo · New thread](../design/Runhall.html#s80) → [072 · Cleo · New thread · Select host](../design/Runhall.html#s928) → [072 · Cleo · Only me · Mira’s MacBook](../design/Runhall.html#s933) → [072 · Cleo · New thread · Mira’s MacBook](../design/Runhall.html#s926) → [073 · Cleo · Northstar kickoff · Mira’s MacBook](../design/Runhall.html#s927) → [073 · Ana · Shared thread · Company server](../design/Runhall.html#s1125)
- **Explore knowledge around a release** — [017 · Company brain · Home](../design/Runhall.html#s24) → [021 · Knowledge graph](../design/Runhall.html#s106) → [021 · Graph · Billing v2](../design/Runhall.html#s740) → [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350)
- **Mention Atlas on an issue** — [035 · Issue board](../design/Runhall.html#s9) → [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350) → [240 · BIL-42 · Mention an agent](../design/Runhall.html#s787) → [039 · BIL-42 · Ask Atlas](../design/Runhall.html#s800) → [038 · BIL-42 · Linked session](../design/Runhall.html#s801) → [241 · BIL-42 · Atlas · Working](../design/Runhall.html#s802) → [241 · BIL-42 · Atlas · Done](../design/Runhall.html#s803) → [038 · BIL-42 · Linked session](../design/Runhall.html#s801)

- **Run a company agent on your computer** — [069 · Atlas · Main thread](../design/Runhall.html#s30) → [081 · Run Atlas · Company server · API](../design/Runhall.html#s616) → [081 · Run Atlas · Mira’s MacBook · Personal plan](../design/Runhall.html#s620) → [083 · Atlas · Local run in progress](../design/Runhall.html#s738) → [106 · Companion · Atlas running on MacBook](../design/Runhall.html#s739) → [082 · Atlas · Mira’s MacBook · My plan](../design/Runhall.html#s621) → [082 · Atlas · Shared result](../design/Runhall.html#s625) → [096 · Teammate reply · Execution](../design/Runhall.html#s715)
- **Pair the desktop companion** — [001 · Inbox](../design/Runhall.html#s0) → [179 · Settings · General](../design/Runhall.html#s56) → [080 · Execution environments](../design/Runhall.html#s615) → [086 · Pair device](../design/Runhall.html#s670) → [099 · Companion · Connect Office Mac mini](../design/Runhall.html#s673) → [100 · Companion · Office Mac mini · Paired](../design/Runhall.html#s675) → [101 · Companion · Use your ChatGPT plan](../design/Runhall.html#s678) → [100 · Companion · Office Mac mini · Connected](../design/Runhall.html#s676) → [080 · Execution environments · Plan connected](../design/Runhall.html#s667) → [085 · Environment · Office Mac mini · MiniReady](../design/Runhall.html#s687) → [081 · Office Mac mini · Atlas · Plan](../design/Runhall.html#s728) → [082 · Office Mac mini · Atlas · Plan · Result](../design/Runhall.html#s729)
- **Switch from a personal subscription to the workspace API** — [069 · Atlas · Main thread](../design/Runhall.html#s30) → [081 · Run Atlas · Company server · API](../design/Runhall.html#s616) → [081 · Run Atlas · Mira’s MacBook · Personal plan](../design/Runhall.html#s620) → [081 · Run Atlas · Runhall Cloud · API](../design/Runhall.html#s618) → [082 · Atlas · Runhall Cloud · Workspace API](../design/Runhall.html#s619)
- **Keep a personal run waiting** — [080 · Execution environments](../design/Runhall.html#s615) → [089 · Execution environments · Run history](../design/Runhall.html#s704) → [090 · Personal plan limit reached · Atlas](../design/Runhall.html#s709) → [093 · Personal run paused · Atlas](../design/Runhall.html#s712)
- **Avoid repeating a sent email** — [080 · Execution environments](../design/Runhall.html#s615) → [089 · Execution environments · Run history](../design/Runhall.html#s704) → [090 · Waiting for Office Mac mini · Cleo](../design/Runhall.html#s705) → [091 · Continue on company credits? · Cleo](../design/Runhall.html#s706) → [092 · Workspace run completed · Cleo](../design/Runhall.html#s707) → [126 · Northstar](../design/Runhall.html#s174)
- **Set a shared default** — [080 · Execution environments](../design/Runhall.html#s615) → [087 · Workspace · Execution defaults](../design/Runhall.html#s689) → [087 · Workspace · Execution defaults · Cloud](../design/Runhall.html#s690) → [087 · Workspace · Execution defaults · Saved](../design/Runhall.html#s691) → [080 · Execution environments · Cloud default](../design/Runhall.html#s669)
- **Override the environment for Atlas** — [069 · Atlas · Main thread](../design/Runhall.html#s30) → [070 · Atlas · Agent options](../design/Runhall.html#s38) → [071 · Atlas · settings](../design/Runhall.html#s47) → [088 · Atlas · Execution defaults](../design/Runhall.html#s695) → [088 · Atlas · Execution defaults · Cloud](../design/Runhall.html#s696) → [088 · Atlas · Execution defaults · Saved](../design/Runhall.html#s697) → [081 · Run Atlas · Runhall Cloud · API](../design/Runhall.html#s618) → [082 · Atlas · Runhall Cloud · Workspace API](../design/Runhall.html#s619)
- **Inspect scheduled execution** — [109 · Warm lead follow-up](../design/Runhall.html#s255) → [117 · Review leads](../design/Runhall.html#s262) → [095 · Sales automation · Execution](../design/Runhall.html#s714) → [084 · Environment · Company server · Server](../design/Runhall.html#s683)
- **Disconnect one computer** — [080 · Execution environments](../design/Runhall.html#s615) → [085 · Environment · Mira’s MacBook · Device](../design/Runhall.html#s685) → [094 · Disconnect Mira’s MacBook](../design/Runhall.html#s713) → [080 · Execution environments · Device disconnected](../design/Runhall.html#s668)
- **Use a personal workspace** — [157 · Switch workspace · Forma Labs](../design/Runhall.html#s548) → [159 · Personal · Inbox](../design/Runhall.html#s559) → [165 · Personal · Io](../design/Runhall.html#s565) → [176 · Personal · Io · Execution on server](../design/Runhall.html#s716) → [176 · Personal · Io · Execution on MacBook](../design/Runhall.html#s717) → [177 · Personal · Io · Result on MacBook](../design/Runhall.html#s719)
- **Compare the same question across workspaces** — [001 · Inbox](../design/Runhall.html#s0) → [157 · Switch workspace · Forma Labs](../design/Runhall.html#s548) → [159 · Personal · Inbox](../design/Runhall.html#s559) → [160 · Personal · Pages](../design/Runhall.html#s560) → [161 · Personal · Brain](../design/Runhall.html#s561) → [157 · Switch workspace · Personal](../design/Runhall.html#s554) → [159 · Juniper · Inbox](../design/Runhall.html#s577) → [160 · Juniper · Pages](../design/Runhall.html#s578) → [161 · Juniper · Company brain](../design/Runhall.html#s579)
- **Start a private workspace** — [157 · Switch workspace · Forma Labs](../design/Runhall.html#s548) → [158 · Create workspace · Team · Forma Labs](../design/Runhall.html#s549) → [158 · Create workspace · Private · Forma Labs](../design/Runhall.html#s550) → [159 · Field notes · Welcome to Field notes](../design/Runhall.html#s607) → [168 · Field notes · Settings](../design/Runhall.html#s614)
- **Create a team and invite a teammate** — [157 · Switch workspace · Forma Labs](../design/Runhall.html#s548) → [158 · Create workspace · Team · Forma Labs](../design/Runhall.html#s549) → [159 · Orbit Works · Welcome to Orbit Works](../design/Runhall.html#s596) → [178 · Orbit Works · Invite a teammate](../design/Runhall.html#s606) → [170 · Orbit Works · Teammates](../design/Runhall.html#s605)
- **Check a member’s access** — [157 · Switch workspace · Forma Labs](../design/Runhall.html#s548) → [159 · Juniper · Inbox](../design/Runhall.html#s577) → [170 · Juniper · Teammates](../design/Runhall.html#s588) → [168 · Juniper · Settings](../design/Runhall.html#s586) → [169 · Juniper · This item is unavailable](../design/Runhall.html#s587) → [157 · Switch workspace · Juniper](../design/Runhall.html#s551)
- **Record a private note** — [159 · Personal · Inbox](../design/Runhall.html#s559) → [163 · Personal · Choose a studio date](../design/Runhall.html#s563) → [171 · Personal · Record meeting](../design/Runhall.html#s570) → [172 · Personal · Studio notes](../design/Runhall.html#s571) → [173 · Personal · Studio notes](../design/Runhall.html#s574) → [175 · Personal · Studio notes](../design/Runhall.html#s576) → [161 · Personal · Brain](../design/Runhall.html#s561)
- **Return to the first company** — [157 · Switch workspace · Juniper](../design/Runhall.html#s551) → [001 · Inbox](../design/Runhall.html#s0) → [035 · Issue board](../design/Runhall.html#s9) → [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350)
- **Record from a ticket** — [035 · Issue board](../design/Runhall.html#s9) → [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350) → [047 · Record meeting · BIL-42](../design/Runhall.html#s391) → [048 · Live transcript · BIL-42 · 00:08](../design/Runhall.html#s392) → [049 · Live transcript · BIL-42 · 00:13](../design/Runhall.html#s395) → [050 · Live transcript · BIL-42 · 00:18](../design/Runhall.html#s398) → [052 · Transcript · BIL-42 · 00:18](../design/Runhall.html#s400) → [038 · BIL-42 · Checkout retries · Meeting transcript · 00:18](../design/Runhall.html#s404)
- **Pause and resume** — [048 · Live transcript · BIL-42 · 00:08](../design/Runhall.html#s392) → [051 · Paused · BIL-42 · 00:08](../design/Runhall.html#s393) → [048 · Live transcript · BIL-42 · 00:08](../design/Runhall.html#s392) → [049 · Live transcript · BIL-42 · 00:13](../design/Runhall.html#s395)
- **Stop before a promise** — [049 · Live transcript · BIL-42 · 00:13](../design/Runhall.html#s395) → [051 · Paused · BIL-42 · 00:13](../design/Runhall.html#s396) → [052 · Transcript · BIL-42 · 00:13](../design/Runhall.html#s397) → [038 · BIL-42 · Checkout retries · Meeting transcript · 00:13](../design/Runhall.html#s403)
- **Trace the follow-up to the speaker** — [052 · Transcript · BIL-42 · 00:18](../design/Runhall.html#s400) → [038 · BIL-44 · Verify the production fix · From meeting · 00:18](../design/Runhall.html#s405) → [053 · Brain · BIL-42 · Meeting commitment](../design/Runhall.html#s406) → [052 · Transcript · BIL-42 · 00:18](../design/Runhall.html#s400)
- **Follow a blocker** — [035 · Issue board](../design/Runhall.html#s9) → [038 · BIL-43 · Billing v2 release](../design/Runhall.html#s365) → [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350) → [239 · BIL-42 · Checkout retries · More actions](../design/Runhall.html#s744) → [206 · GitHub](../design/Runhall.html#s206) → [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350)
- **Read an issue from search** — [017 · Company brain · Home](../design/Runhall.html#s24) → [021 · Knowledge graph](../design/Runhall.html#s106) → [022 · Search company knowledge](../design/Runhall.html#s107) → [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350) → [040 · Brain · BIL-42 · In progress](../design/Runhall.html#s353) → [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350)
- **Find the same issue in three views** — [035 · Issue board](../design/Runhall.html#s9) → [036 · Issue list](../design/Runhall.html#s152) → [037 · Company brain · Issues](../design/Runhall.html#s330) → [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350)
- **Discuss a blocker** — [035 · Issue board](../design/Runhall.html#s9) → [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350) → [039 · BIL-42 · Checkout retries · Comment draft](../design/Runhall.html#s351) → [038 · BIL-42 · Checkout retries · New comment](../design/Runhall.html#s352) → [040 · Brain · BIL-42 · Latest comment](../design/Runhall.html#s354) → [038 · BIL-42 · Checkout retries · New comment](../design/Runhall.html#s352)
- **Check the new status in the brain** — [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350) → [041 · BIL-42 · Checkout retries · Change status](../design/Runhall.html#s386) → [038 · BIL-42 · Checkout retries · Waiting](../design/Runhall.html#s385) → [035 · Issue board · Checkout waiting](../design/Runhall.html#s331) → [037 · Company brain · Issues · Waiting](../design/Runhall.html#s333) → [040 · Brain · BIL-42 · Waiting](../design/Runhall.html#s388) → [038 · BIL-42 · Checkout retries · Waiting](../design/Runhall.html#s385)
- **Create a follow-up** — [035 · Issue board](../design/Runhall.html#s9) → [042 · New issue](../design/Runhall.html#s390) → [038 · BIL-44 · Verify the production fix](../design/Runhall.html#s380) → [035 · Issue board · Issue created](../design/Runhall.html#s337) → [036 · Issue list · Created](../design/Runhall.html#s338) → [037 · Company brain · Issues · Created](../design/Runhall.html#s339) → [038 · BIL-44 · Verify the production fix](../design/Runhall.html#s380)
- **Complete a delegated issue** — [035 · Issue board](../design/Runhall.html#s9) → [038 · PIL-91 · Send the deck](../design/Runhall.html#s360) → [041 · Update task 91](../design/Runhall.html#s153) → [038 · PIL-91 · Send the deck · Done](../design/Runhall.html#s387) → [040 · Brain · PIL-91 · Done](../design/Runhall.html#s389) → [038 · PIL-91 · Send the deck · Done](../design/Runhall.html#s387) → [063 · Deck delivered](../design/Runhall.html#s134)
- **See the new agent as a colleague** — [064 · Agent roster](../design/Runhall.html#s10) → [065 · Describe a job](../design/Runhall.html#s14) → [066 · Agent configuration](../design/Runhall.html#s15) → [007 · Result · Sage is active](../design/Runhall.html#s23) → [069 · Sage · Main thread](../design/Runhall.html#s328) → [069 · Sage · Ana’s view](../design/Runhall.html#s329)
- **Open a company thread** — [069 · Cleo · Main thread](../design/Runhall.html#s28) → [072 · Cleo · New thread](../design/Runhall.html#s80) → [073 · Cleo · Northstar kickoff](../design/Runhall.html#s81) → [073 · Cleo · Ana’s view](../design/Runhall.html#s82) → [073 · Cleo · Ana replied](../design/Runhall.html#s84)
- **Start and reopen a private thread** — [069 · Cleo · Main thread](../design/Runhall.html#s28) → [072 · Cleo · New thread](../design/Runhall.html#s80) → [072 · Cleo · Only me](../design/Runhall.html#s239) → [073 · Cleo · Pricing ideas](../design/Runhall.html#s240) → [069 · Cleo · My threads](../design/Runhall.html#s311) → [073 · Cleo · Pricing ideas](../design/Runhall.html#s240)
- **Inspect a branching workflow** — [107 · Automations](../design/Runhall.html#s163) → [109 · Warm lead follow-up](../design/Runhall.html#s255) → [117 · Eligible for outreach?](../design/Runhall.html#s263) → [114 · Test run · Warm lead](../design/Runhall.html#s256) → [115 · Test output](../design/Runhall.html#s266)
- **Edit a trigger and publish** — [107 · Automations](../design/Runhall.html#s163) → [109 · Warm lead follow-up](../design/Runhall.html#s255) → [117 · Weekday schedule](../design/Runhall.html#s261) → [109 · Workflow draft · v4](../design/Runhall.html#s257) → [109 · Published · v4](../design/Runhall.html#s258)
- **Review a live run** — [107 · Automations](../design/Runhall.html#s163) → [109 · Warm lead follow-up](../design/Runhall.html#s255) → [116 · Run history · Warm lead follow-up](../design/Runhall.html#s260) → [120 · Delivery confirmed](../design/Runhall.html#s319)
- **Look up a contact and deal** — [124 · CRM · Companies](../design/Runhall.html#s173) → [125 · CRM · Contacts](../design/Runhall.html#s271) → [127 · Ren Park](../design/Runhall.html#s280) → [126 · Northstar](../design/Runhall.html#s174) → [134 · Northstar / Pilot](../design/Runhall.html#s176) → [130 · Northstar · Follow-up](../design/Runhall.html#s309)
- **Change a deal stage** — [131 · Sales · Open deals](../design/Runhall.html#s274) → [132 · Sales · Change stage](../design/Runhall.html#s278) → [131 · Sales · Stage updated](../design/Runhall.html#s279)
- **Manage the company** — [001 · Inbox](../design/Runhall.html#s0) → [179 · Settings · General](../design/Runhall.html#s56) → [182 · Company profile](../design/Runhall.html#s59) → [182 · Company profile updated](../design/Runhall.html#s60)
- **Invite a teammate** — [001 · Inbox](../design/Runhall.html#s0) → [183 · Teammates](../design/Runhall.html#s61) → [184 · Invite a teammate](../design/Runhall.html#s62) → [185 · Invitation sent](../design/Runhall.html#s63) → [186 · Join Forma Labs](../design/Runhall.html#s67) → [187 · You’re on the team](../design/Runhall.html#s68) → [155 · Welcome, Noor](../design/Runhall.html#s189)
- **Reassign work on departure** — [183 · Teammates](../design/Runhall.html#s61) → [189 · Ana Rivera](../design/Runhall.html#s71) → [246 · Ana Rivera · More actions](../design/Runhall.html#s1040) → [193 · Remove Ana Rivera?](../design/Runhall.html#s78) → [194 · Ana’s access has ended](../design/Runhall.html#s79)
- **Configure Cleo from chat** — [069 · Cleo · Main thread](../design/Runhall.html#s28) → [070 · Cleo · Agent options](../design/Runhall.html#s36) → [071 · Cleo · settings](../design/Runhall.html#s44) → [071 · Cleo · edited](../design/Runhall.html#s45) → [071 · Cleo · saved](../design/Runhall.html#s46) → [069 · Cleo · Main thread](../design/Runhall.html#s28)
- **Ask a follow-up** — [017 · Company brain · Home](../design/Runhall.html#s24) → [247 · Ask the brain](../design/Runhall.html#s1486) → [018 · Research in progress](../design/Runhall.html#s25) → [019 · Answer with sources](../design/Runhall.html#s26) → [019 · Follow-up with evidence](../design/Runhall.html#s27) → [038 · PIL-90 · Pilot checklist](../design/Runhall.html#s340) → [240 · PIL-90 · Mention an agent](../design/Runhall.html#s753) → [039 · PIL-90 · Ask June](../design/Runhall.html#s766) → [038 · PIL-90 · Linked session](../design/Runhall.html#s767) → [241 · PIL-90 · June · Working](../design/Runhall.html#s768)
- **Trace a disagreement** — [017 · Company brain · Home](../design/Runhall.html#s24) → [021 · Knowledge graph](../design/Runhall.html#s106) → [022 · Search company knowledge](../design/Runhall.html#s107) → [024 · Why did the release move?](../design/Runhall.html#s108) → [026 · Which date should we use?](../design/Runhall.html#s111) → [027 · Correction recorded](../design/Runhall.html#s112)
- **Check a meeting action** — [021 · Knowledge graph](../design/Runhall.html#s106) → [045 · Notetaker](../design/Runhall.html#s125) → [246 · Meetings · More actions](../design/Runhall.html#s743) → [054 · Add a transcript](../design/Runhall.html#s126) → [057 · Pilot review](../design/Runhall.html#s128) → [060 · Send the deck](../design/Runhall.html#s129) → [062 · Delegate to June](../design/Runhall.html#s132) → [063 · June is preparing the deck](../design/Runhall.html#s133)

## How to read the map

FigCraft has 240 editable views grouped into 15 areas, plus a separate first-run entry point. Search for the three-digit frame number. To change the sample data on a frame, choose the variable mode for that view or follow a link in Present. The same number can appear several times along a path as the data changes. The links open those exact examples in the offline walkthrough.

Choose **Projects** in the workspace sidebar for the portfolio. Each project opens on Overview. Its Issues tab shows just that project. In the separate **Issues** sidebar destination, choose **Group by → Project** to compare projects. Use **F** to filter or **⌘ B** to switch layouts. In an issue, the arrow buttons or **↑** and **↓** step through the sample issues. **Esc** returns to the board.

**Superseded execution examples.** The walkthrough still allows Everyone on Mira’s personal plan and shows a personal run launched from a shared chat. The [current rules](requirements/providers.md#model-9-choose-an-environment-for-a-thread) require a private spinoff for personal billing. Sharing a finished conversation creates a separate workspace-funded thread. Treat the older paths as historical design examples.

Frame 080 opens Execution environments. Open Atlas from the sidebar, choose Mira’s MacBook in the composer and start the run. The companion shows the same activity. Opening a local harness connection in frame 097 is a separate action. The prototype simulates OAuth, device pairing, billing, shared state and tool calls.

On the first decision, **Tab** sends, **Space** starts a voice edit, **E** suggests a change, **⌘ L** opens Later and **↓** shows the queue. Edits are scripted. Use the matching button when the operating system reserves a shortcut.

## Verification

The 240 views contain 1,854 examples with 35,033 native interactions. Navigation checks start at the inbox and the first-run wizard. The walkthrough demonstrates intended behavior without running real agents.

## Company memory for people and agents

### MEM-1 Remember the original

[Read acceptance criteria](requirements/company-brain.md#mem-1-remember-the-original) · [054 · Upload transcript](../design/Runhall.html#s126) · [025 · Release review](../design/Runhall.html#s110) · [032 · Revision history](../design/Runhall.html#s119) · [058 · Two notes, one meeting](../design/Runhall.html#s135)

### MEM-2 Ask for a reason

[Read acceptance criteria](requirements/company-brain.md#mem-2-ask-for-a-reason) · [024 · Ask about a source](../design/Runhall.html#s108) · [025 · Release review](../design/Runhall.html#s110) · [033 · Source coverage](../design/Runhall.html#s120)

### MEM-3 Separate past and present

[Read acceptance criteria](requirements/company-brain.md#mem-3-separate-past-and-present) · [024 · Ask about a source](../design/Runhall.html#s109) · [026 · Which date should we use?](../design/Runhall.html#s111) · [027 · Correction recorded](../design/Runhall.html#s112)

### MEM-4 Bring context to the job

[Read acceptance criteria](requirements/company-brain.md#mem-4-bring-context-to-the-job) · [028 · Billing release brief](../design/Runhall.html#s113) · [211 · Company brain MCP](../design/Runhall.html#s211) · [198 · Connection health](../design/Runhall.html#s198)

### MEM-5 Identify the right person

[Read acceptance criteria](requirements/company-brain.md#mem-5-identify-the-right-person) · [030 · People and aliases](../design/Runhall.html#s116)

### MEM-6 Repair a mistaken memory

[Read acceptance criteria](requirements/company-brain.md#mem-6-repair-a-mistaken-memory) · [026 · Which date should we use?](../design/Runhall.html#s111) · [027 · Correction recorded](../design/Runhall.html#s112) · [025 · Release review](../design/Runhall.html#s110)

### MEM-7 Learn from outside meetings

[Read acceptance criteria](requirements/company-brain.md#mem-7-learn-from-outside-meetings) · [031 · Files and linked documents](../design/Runhall.html#s118) · [034 · Add a document](../design/Runhall.html#s123) · [032 · Revision history](../design/Runhall.html#s119) · [021 · Knowledge graph](../design/Runhall.html#s106)

### MEM-8 Follow changes

[Read acceptance criteria](requirements/company-brain.md#mem-8-follow-changes) · [029 · Since Tuesday](../design/Runhall.html#s114) · [059 · Before the next pilot review](../design/Runhall.html#s138)

### MEM-9 Recall how the company works

[Read acceptance criteria](requirements/company-brain.md#mem-9-recall-how-the-company-works) · [024 · Ask about a source](../design/Runhall.html#s115) · [032 · Revision history](../design/Runhall.html#s119)

### MEM-10 Search precisely or by meaning

[Read acceptance criteria](requirements/company-brain.md#mem-10-search-precisely-or-by-meaning) · [022 · Search company knowledge](../design/Runhall.html#s107) · [023 · Narrow the search](../design/Runhall.html#s122) · [024 · Ask about a source](../design/Runhall.html#s108)

### MEM-11 Show what the brain is missing

[Read acceptance criteria](requirements/company-brain.md#mem-11-show-what-the-brain-is-missing) · [033 · Source coverage](../design/Runhall.html#s120)

### MEM-12 Remember work as it happens

[Read acceptance criteria](requirements/company-brain.md#mem-12-remember-work-as-it-happens) · [073 · Thread conversation](../design/Runhall.html#s81) · [025 · Release review](../design/Runhall.html#s110) · [024 · Ask about a source](../design/Runhall.html#s109) · [120 · Delivery receipt](../design/Runhall.html#s167) · [219 · Trash](../design/Runhall.html#s213) · [220 · Calendar availability](../design/Runhall.html#s214)

### MEM-13 Ask the brain in conversation

[Read acceptance criteria](requirements/company-brain.md#mem-13-ask-the-brain-in-conversation) · [017 · Company brain · Home](../design/Runhall.html#s24) · [018 · Research in progress](../design/Runhall.html#s25) · [019 · Answer with sources](../design/Runhall.html#s26) · [003 · Sources](../design/Runhall.html#s4) · [020 · Company brain](../design/Runhall.html#s8) · [069 · Agent chat](../design/Runhall.html#s28) · [005 · Meeting action](../design/Runhall.html#s6) · [038 · Issue details](../design/Runhall.html#s340) · [037 · Issues in the brain](../design/Runhall.html#s330) · [040 · Ask about an issue](../design/Runhall.html#s353) · [247 · Ask the brain](../design/Runhall.html#s1486)

### MEM-14 Retrieve issues as company knowledge

[Read acceptance criteria](requirements/company-brain.md#mem-14-retrieve-issues-as-company-knowledge) · [017 · Company brain · Home](../design/Runhall.html#s24) · [021 · Knowledge graph](../design/Runhall.html#s106) · [022 · Search company knowledge](../design/Runhall.html#s107) · [037 · Issues in the brain](../design/Runhall.html#s330) · [038 · Issue details](../design/Runhall.html#s385) · [040 · Ask about an issue](../design/Runhall.html#s388) · [053 · Ask about a meeting](../design/Runhall.html#s406) · [052 · Saved transcript](../design/Runhall.html#s400)

### MEM-15 Explore the knowledge graph

[Read acceptance criteria](requirements/company-brain.md#mem-15-explore-the-knowledge-graph) · [017 · Company brain · Home](../design/Runhall.html#s24) · [021 · Knowledge graph](../design/Runhall.html#s106) · [021 · Knowledge graph](../design/Runhall.html#s740) · [038 · Issue details](../design/Runhall.html#s350) · [246 · More actions](../design/Runhall.html#s742)

### MEM-16 Organize linked Markdown pages

[Read acceptance criteria](requirements/company-brain.md#mem-16-organize-linked-markdown-pages) · [017 · Company brain · Home](../design/Runhall.html#s24) · [248 · Markdown editor](../design/Runhall.html#s1501) · [017 · Company brain · Home](../design/Runhall.html#s1499) · [017 · Company brain · Home](../design/Runhall.html#s1498) · [248 · Markdown editor](../design/Runhall.html#s1503) · [017 · Company brain · Home](../design/Runhall.html#s1496) · [017 · Company brain · Home](../design/Runhall.html#s1497) · [221 · Page access](../design/Runhall.html#s215) · [017 · Company brain · Home](../design/Runhall.html#s218) · [219 · Trash](../design/Runhall.html#s213) · [219 · Trash](../design/Runhall.html#s219)

### MEM-17 Recover a deleted page

[Read acceptance criteria](requirements/company-brain.md#mem-17-recover-a-deleted-page) · [017 · Finance handbook](../design/Runhall.html#s1496) · [017 · Finance handbook · Options](../design/Runhall.html#s218) · [017 · Home · Page moved to Trash](../design/Runhall.html#s1500) · [219 · Trash](../design/Runhall.html#s213) · [219 · Trash · Restored](../design/Runhall.html#s219)

**Coverage limit.** Expiry and revocation need controlled-clock and access tests.

## Decision inbox

### DEC-1 See what deserves attention

[Read acceptance criteria](requirements/inbox.md#dec-1-see-what-deserves-attention) · [001 · Decision inbox](../design/Runhall.html#s0) · [004 · Release choice](../design/Runhall.html#s5) · [006 · Opportunity](../design/Runhall.html#s7) · [009 · History](../design/Runhall.html#s150) · [007 · Decision outcome](../design/Runhall.html#s21) · [009 · History](../design/Runhall.html#s13) · [016 · You’re all caught up](../design/Runhall.html#s151) · [010 · Inbox menu and queue](../design/Runhall.html#s139) · [010 · Inbox menu and queue](../design/Runhall.html#s1438)

### DEC-2 Steer the work

[Read acceptance criteria](requirements/inbox.md#dec-2-steer-the-work) · [001 · Decision inbox](../design/Runhall.html#s0) · [002 · Steer the draft](../design/Runhall.html#s1) · [011 · Revision history](../design/Runhall.html#s140) · [007 · Decision outcome](../design/Runhall.html#s3)

### DEC-3 Act from the keyboard

[Read acceptance criteria](requirements/inbox.md#dec-3-act-from-the-keyboard) · [015 · Keyboard shortcuts](../design/Runhall.html#s148) · [001 · Decision inbox](../design/Runhall.html#s0) · [002 · Steer the draft](../design/Runhall.html#s1) · [007 · Decision outcome](../design/Runhall.html#s3) · [002 · Steer the draft](../design/Runhall.html#s1437)

### DEC-4 Resolve once across teammates

[Read acceptance criteria](requirements/inbox.md#dec-4-resolve-once-across-teammates) · [009 · History](../design/Runhall.html#s141) · [075 · Run interrupted](../design/Runhall.html#s86) · [120 · Delivery receipt](../design/Runhall.html#s167)

### DEC-5 Wait for a signal

[Read acceptance criteria](requirements/inbox.md#dec-5-wait-for-a-signal) · [008 · Later](../design/Runhall.html#s12) · [012 · Later](../design/Runhall.html#s142) · [008 · Later](../design/Runhall.html#s143)

**Coverage limit.** The Later menu still shows a direct reassignment example. The current requirement transfers responsibility on the thread, subject to eligibility.

### DEC-6 Learn what matters to me

[Read acceptance criteria](requirements/inbox.md#dec-6-learn-what-matters-to-me) · [006 · Opportunity](../design/Runhall.html#s7) · [007 · Decision outcome](../design/Runhall.html#s22) · [014 · Inbox preferences](../design/Runhall.html#s147)

### DEC-7 Answer the same request from either surface

[Read acceptance criteria](requirements/inbox.md#dec-7-answer-the-same-request-from-either-surface) · [001 · Inbox](../design/Runhall.html#s0) · [069 · Cleo · Main thread](../design/Runhall.html#s28) · [002 · Steer the draft](../design/Runhall.html#s1) · [001 · Revised reply](../design/Runhall.html#s2) · [007 · Result · Reply sent to Ren Park](../design/Runhall.html#s3) · [009 · History](../design/Runhall.html#s13)

**Coverage limit.** The scripted links demonstrate the two entry points. Synchronization and duplicate delivery need multi-client tests.

### DEC-8 Read a result without making a decision

[Read acceptance criteria](requirements/inbox.md#dec-8-read-a-result-without-making-a-decision) · [001 · Inbox](../design/Runhall.html#s0) · [006 · Opportunity](../design/Runhall.html#s7) · [009 · History](../design/Runhall.html#s13)

**Coverage limit.** The opportunity and history show related content. A purely informational result with no action and per-reader state still needs design.

## Multiplayer workspace

### TEAM-1 Start a company

[Read acceptance criteria](requirements/team.md#team-1-start-a-company) · [180 · Create a company](../design/Runhall.html#s57) · [181 · Welcome to Forma Labs](../design/Runhall.html#s58) · [184 · Invite a teammate](../design/Runhall.html#s62) · [185 · Invitation status](../design/Runhall.html#s63) · [186 · Join Forma Labs](../design/Runhall.html#s67) · [187 · You’re on the team](../design/Runhall.html#s68) · [076 · Manage agents](../design/Runhall.html#s87)

### TEAM-2 Share work in progress

[Read acceptance criteria](requirements/team.md#team-2-share-work-in-progress) · [072 · New thread](../design/Runhall.html#s80) · [073 · Thread conversation](../design/Runhall.html#s81) · [074 · Cleo · Ask Ana in thread](../design/Runhall.html#s85)

### TEAM-3 Share company context by default

[Read acceptance criteria](requirements/team.md#team-3-share-company-context-by-default) · [220 · Calendar availability](../design/Runhall.html#s214) · [200 · One passage shared](../design/Runhall.html#s200) · [194 · Ana’s access has ended](../design/Runhall.html#s79) · [017 · Company brain · Home](../design/Runhall.html#s216) · [179 · Workspace settings](../design/Runhall.html#s56) · [017 · Company brain · Home](../design/Runhall.html#s24)

### TEAM-4 Run from another surface

[Read acceptance criteria](requirements/team.md#team-4-run-from-another-surface) · [078 · Create a bot](../design/Runhall.html#s102) · [079 · Bot channel](../design/Runhall.html#s103)

### TEAM-5 Add finer read permissions

[Read acceptance criteria](requirements/team.md#team-5-add-finer-read-permissions) · [221 · Page access](../design/Runhall.html#s215) · [017 · Company brain · Home](../design/Runhall.html#s216) · [017 · Company brain · Home](../design/Runhall.html#s217) · [071 · Agent settings](../design/Runhall.html#s44) · [071 · Agent settings](../design/Runhall.html#s1523) · [017 · Company brain · Home](../design/Runhall.html#s1496)

### TEAM-6 Manage company settings

[Read acceptance criteria](requirements/team.md#team-6-manage-company-settings) · [179 · Workspace settings](../design/Runhall.html#s56) · [182 · Company profile](../design/Runhall.html#s59)

### TEAM-7 Manage teammates and invitations

[Read acceptance criteria](requirements/team.md#team-7-manage-teammates-and-invitations) · [183 · Teammates](../design/Runhall.html#s61) · [184 · Invite a teammate](../design/Runhall.html#s62) · [185 · Invitation status](../design/Runhall.html#s63) · [188 · Teammate filter](../design/Runhall.html#s69) · [189 · Teammate details](../design/Runhall.html#s71) · [190 · Sign-in link sent](../design/Runhall.html#s75) · [191 · Transfer ownership](../design/Runhall.html#s76) · [192 · Jay owns Forma Labs](../design/Runhall.html#s77) · [170 · Workspace members](../design/Runhall.html#s588) · [178 · Orbit Works · Invite a teammate](../design/Runhall.html#s606) · [183 · Teammates](../design/Runhall.html#s1033)

### TEAM-8 Remove a teammate and reassign work

[Read acceptance criteria](requirements/team.md#team-8-remove-a-teammate-and-reassign-work) · [189 · Teammate details](../design/Runhall.html#s71) · [193 · Remove Ana Rivera?](../design/Runhall.html#s78) · [194 · Ana’s access has ended](../design/Runhall.html#s79) · [077 · Manage agent](../design/Runhall.html#s99) · [198 · Connection health](../design/Runhall.html#s198)

### TEAM-9 Create and switch workspaces

[Read acceptance criteria](requirements/team.md#team-9-create-and-switch-workspaces) · [001 · Decision inbox](../design/Runhall.html#s0) · [179 · Workspace settings](../design/Runhall.html#s56) · [157 · Switch workspace](../design/Runhall.html#s548) · [158 · Create workspace](../design/Runhall.html#s549) · [159 · Workspace inbox](../design/Runhall.html#s577) · [160 · Workspace pages](../design/Runhall.html#s578) · [161 · Workspace answer](../design/Runhall.html#s579) · [162 · Workspace issues](../design/Runhall.html#s580) · [163 · Studio date](../design/Runhall.html#s581) · [164 · Workspace meetings](../design/Runhall.html#s582) · [165 · Workspace agents](../design/Runhall.html#s583) · [166 · Workspace automations](../design/Runhall.html#s584) · [167 · Workspace connections](../design/Runhall.html#s585) · [168 · Workspace settings](../design/Runhall.html#s586) · [169 · Item unavailable](../design/Runhall.html#s587) · [170 · Workspace members](../design/Runhall.html#s588) · [171 · Start recording](../design/Runhall.html#s589) · [172 · Live notes · First speaker](../design/Runhall.html#s590) · [174 · Paused notes](../design/Runhall.html#s591) · [175 · Saved notes](../design/Runhall.html#s592) · [173 · Live notes · Follow-up](../design/Runhall.html#s593) · [178 · Orbit Works · Invite a teammate](../design/Runhall.html#s606) · [176 · Workspace environments](../design/Runhall.html#s720) · [177 · Local or server result](../design/Runhall.html#s722)

### TEAM-10 Create a private workspace

[Read acceptance criteria](requirements/team.md#team-10-create-a-private-workspace) · [157 · Switch workspace](../design/Runhall.html#s548) · [158 · Create workspace](../design/Runhall.html#s550) · [159 · Workspace inbox](../design/Runhall.html#s559) · [160 · Workspace pages](../design/Runhall.html#s560) · [161 · Workspace answer](../design/Runhall.html#s561) · [162 · Workspace issues](../design/Runhall.html#s562) · [163 · Studio date](../design/Runhall.html#s563) · [164 · Workspace meetings](../design/Runhall.html#s564) · [165 · Workspace agents](../design/Runhall.html#s565) · [166 · Workspace automations](../design/Runhall.html#s566) · [167 · Workspace connections](../design/Runhall.html#s567) · [168 · Workspace settings](../design/Runhall.html#s568) · [169 · Item unavailable](../design/Runhall.html#s569) · [171 · Start recording](../design/Runhall.html#s570) · [172 · Live notes · First speaker](../design/Runhall.html#s571) · [174 · Paused notes](../design/Runhall.html#s572) · [175 · Saved notes](../design/Runhall.html#s573) · [173 · Live notes · Follow-up](../design/Runhall.html#s574) · [176 · Workspace environments](../design/Runhall.html#s716) · [177 · Local or server result](../design/Runhall.html#s718)

### TEAM-11 Keep workspaces isolated

[Read acceptance criteria](requirements/team.md#team-11-keep-workspaces-isolated) · [157 · Switch workspace](../design/Runhall.html#s548) · [160 · Workspace pages](../design/Runhall.html#s560) · [161 · Workspace answer](../design/Runhall.html#s561) · [175 · Saved notes](../design/Runhall.html#s576) · [165 · Workspace agents](../design/Runhall.html#s565) · [166 · Workspace automations](../design/Runhall.html#s566) · [167 · Workspace connections](../design/Runhall.html#s567) · [168 · Workspace settings](../design/Runhall.html#s568) · [169 · Item unavailable](../design/Runhall.html#s569) · [176 · Workspace environments](../design/Runhall.html#s717) · [094 · Disconnect Mira’s MacBook](../design/Runhall.html#s713)

### TEAM-12 Complete first-run setup

[Read acceptance criteria](requirements/team.md#team-12-complete-first-run-setup) · [180 · Create a company](../design/Runhall.html#s57) · [181 · Welcome to Forma Labs](../design/Runhall.html#s58) · [016 · You’re all caught up](../design/Runhall.html#s151) · [179 · Settings · General](../design/Runhall.html#s56)

## Create agents and bots in plain language

### AGENT-1 Describe a job

[Read acceptance criteria](requirements/agents.md#agent-1-describe-a-job) · [065 · Describe a job](../design/Runhall.html#s14) · [066 · Agent configuration](../design/Runhall.html#s15) · [067 · Sage settings](../design/Runhall.html#s100) · [207 · Map a tool to June](../design/Runhall.html#s207) · [069 · Agent chat](../design/Runhall.html#s328)

### AGENT-2 Edit and activate

[Read acceptance criteria](requirements/agents.md#agent-2-edit-and-activate) · [066 · Agent configuration](../design/Runhall.html#s15) · [067 · Sage settings](../design/Runhall.html#s100) · [068 · Sage is ready](../design/Runhall.html#s101) · [007 · Decision outcome](../design/Runhall.html#s23) · [071 · Agent settings](../design/Runhall.html#s44)

### AGENT-3 Create a bot identity

[Read acceptance criteria](requirements/agents.md#agent-3-create-a-bot-identity) · [078 · Create a bot](../design/Runhall.html#s102) · [079 · Bot channel](../design/Runhall.html#s103)

### AGENT-4 Share a session

[Read acceptance criteria](requirements/agents.md#agent-4-share-a-session) · [072 · New thread](../design/Runhall.html#s80) · [073 · Thread conversation](../design/Runhall.html#s81) · [075 · Run interrupted](../design/Runhall.html#s86) · [120 · Delivery receipt](../design/Runhall.html#s167) · [069 · Agent chat](../design/Runhall.html#s253)

### AGENT-5 Maintain a roster

[Read acceptance criteria](requirements/agents.md#agent-5-maintain-a-roster) · [076 · Manage agents](../design/Runhall.html#s87) · [077 · Manage agent](../design/Runhall.html#s88)

### AGENT-6 Talk to a company agent

[Read acceptance criteria](requirements/agents.md#agent-6-talk-to-a-company-agent) · [064 · Agent roster](../design/Runhall.html#s10) · [069 · Agent chat](../design/Runhall.html#s28) · [072 · New thread](../design/Runhall.html#s80) · [073 · Thread conversation](../design/Runhall.html#s81) · [070 · Chat options](../design/Runhall.html#s1354) · [165 · Workspace agents](../design/Runhall.html#s565) · [165 · Workspace agents](../design/Runhall.html#s583)

### AGENT-7 Configure an existing agent from chat

[Read acceptance criteria](requirements/agents.md#agent-7-configure-an-existing-agent-from-chat) · [070 · Chat options](../design/Runhall.html#s36) · [071 · Agent settings](../design/Runhall.html#s44)

### AGENT-8 Start a company or private thread

[Read acceptance criteria](requirements/agents.md#agent-8-start-a-company-or-private-thread) · [069 · Agent chat](../design/Runhall.html#s28) · [072 · New thread](../design/Runhall.html#s80) · [073 · Thread conversation](../design/Runhall.html#s81)

### AGENT-9 Organize shared threads

[Read acceptance criteria](requirements/agents.md#agent-9-organize-shared-threads) · [069 · Agent chat](../design/Runhall.html#s28) · [242 · Organize thread](../design/Runhall.html#s913) · [243 · Thread status](../design/Runhall.html#s914) · [243 · Thread status](../design/Runhall.html#s915) · [243 · Thread status](../design/Runhall.html#s918)

### AGENT-10 Transfer responsibility for a thread

[Read acceptance criteria](requirements/agents.md#agent-10-transfer-responsibility-for-a-thread) · [073 · Cleo · Northstar kickoff](../design/Runhall.html#s81) · [074 · Cleo · Ask Ana in thread](../design/Runhall.html#s85) · [096 · Teammate reply · Execution](../design/Runhall.html#s715)

**Coverage limit.** The prototype shows asking a teammate and a shared reply. Neither is an ownership transfer. The transfer control, moving unanswered requests and blocking transfer during a personal run still need design.

### AGENT-11 Limit access to an agent

[Read acceptance criteria](requirements/agents.md#agent-11-limit-access-to-an-agent) · [076 · Manage agents](../design/Runhall.html#s87) · [071 · Cleo · settings](../design/Runhall.html#s44) · [071 · Cleo · Page access](../design/Runhall.html#s1523) · [071 · Cleo · All permitted pages](../design/Runhall.html#s1522) · [221 · Page access](../design/Runhall.html#s215)

**Coverage limit.** Agent context selection and page access are shown. A separate control for who may use an agent remains to be designed.

### AGENT-12 Join a shared thread as a co-owner

[Read acceptance criteria](requirements/agents.md#agent-12-join-a-shared-thread-as-a-co-owner) · [073 · Cleo · Northstar kickoff](../design/Runhall.html#s81) · [074 · Cleo · Ask Ana in thread](../design/Runhall.html#s85) · [001 · Inbox](../design/Runhall.html#s0)

**Coverage limit.** Shared replies are illustrated. Self-assignment, multiple owner names and simultaneous resolution across two inboxes are new requirements.

## Meetings and internal commitments

### MEET-1 Import existing meeting text

[Read acceptance criteria](requirements/meetings.md#meet-1-import-existing-meeting-text) · [045 · Notetaker](../design/Runhall.html#s125) · [054 · Upload transcript](../design/Runhall.html#s126) · [057 · Pilot review](../design/Runhall.html#s128)

### MEET-2 Extract commitments by speaker

[Read acceptance criteria](requirements/meetings.md#meet-2-extract-commitments-by-speaker) · [054 · Upload transcript](../design/Runhall.html#s126) · [057 · Pilot review](../design/Runhall.html#s128) · [060 · Meeting action](../design/Runhall.html#s129) · [061 · You have no actions](../design/Runhall.html#s131) · [050 · Live transcript · Action identified](../design/Runhall.html#s398) · [052 · Saved transcript](../design/Runhall.html#s400) · [038 · Issue details](../design/Runhall.html#s405)

### MEET-3 Keep outcomes internal

[Read acceptance criteria](requirements/meetings.md#meet-3-keep-outcomes-internal) · [057 · Pilot review](../design/Runhall.html#s128) · [060 · Meeting action](../design/Runhall.html#s129) · [061 · You have no actions](../design/Runhall.html#s131)

### MEET-4 Choose whether to delegate

[Read acceptance criteria](requirements/meetings.md#meet-4-choose-whether-to-delegate) · [005 · Meeting action](../design/Runhall.html#s6) · [007 · Decision outcome](../design/Runhall.html#s20) · [060 · Meeting action](../design/Runhall.html#s129) · [062 · Delegate to June](../design/Runhall.html#s132) · [063 · Delegated action](../design/Runhall.html#s133) · [038 · Issue details](../design/Runhall.html#s340)

### MEET-5 Transcribe supplied audio

[Read acceptance criteria](requirements/meetings.md#meet-5-transcribe-supplied-audio) · [055 · Transcribe supplied audio](../design/Runhall.html#s136) · [056 · Review speakers](../design/Runhall.html#s137) · [058 · Two notes, one meeting](../design/Runhall.html#s135)

### MEET-6 Prepare for the next discussion

[Read acceptance criteria](requirements/meetings.md#meet-6-prepare-for-the-next-discussion) · [059 · Before the next pilot review](../design/Runhall.html#s138) · [138 · Calendar](../design/Runhall.html#s156)

### MEET-7 Reconcile overlapping notes

[Read acceptance criteria](requirements/meetings.md#meet-7-reconcile-overlapping-notes) · [058 · Two notes, one meeting](../design/Runhall.html#s135) · [063 · Delegated action](../design/Runhall.html#s134)

### MEET-8 Record a meeting from an issue

[Read acceptance criteria](requirements/meetings.md#meet-8-record-a-meeting-from-an-issue) · [035 · Board](../design/Runhall.html#s9) · [038 · Issue details](../design/Runhall.html#s350) · [017 · Company brain · Home](../design/Runhall.html#s24) · [045 · Notetaker](../design/Runhall.html#s125) · [046 · Record meeting · Choose issue](../design/Runhall.html#s401) · [118 · Schedule](../design/Runhall.html#s165) · [047 · Recording setup](../design/Runhall.html#s391) · [048 · Live transcript · First speaker](../design/Runhall.html#s392) · [051 · Paused transcript](../design/Runhall.html#s393) · [049 · Live transcript · Second speaker](../design/Runhall.html#s395) · [050 · Live transcript · Action identified](../design/Runhall.html#s398) · [163 · Studio date](../design/Runhall.html#s563) · [171 · Start recording](../design/Runhall.html#s570) · [172 · Live notes · First speaker](../design/Runhall.html#s571) · [173 · Live notes · Follow-up](../design/Runhall.html#s574)

### MEET-9 Return to a recorded discussion

[Read acceptance criteria](requirements/meetings.md#meet-9-return-to-a-recorded-discussion) · [045 · Notetaker](../design/Runhall.html#s125) · [038 · Issue details](../design/Runhall.html#s350) · [052 · Saved transcript](../design/Runhall.html#s394) · [053 · Ask about a meeting](../design/Runhall.html#s406) · [175 · Saved notes](../design/Runhall.html#s576)

### MEET-10 Browse meetings in a table

[Read acceptance criteria](requirements/meetings.md#meet-10-browse-meetings-in-a-table) · [045 · Notetaker](../design/Runhall.html#s125) · [246 · More actions](../design/Runhall.html#s743) · [054 · Upload transcript](../design/Runhall.html#s126) · [048 · Live transcript · First speaker](../design/Runhall.html#s1487) · [052 · Saved transcript](../design/Runhall.html#s1495)

### MEET-11 Start recording without an issue

[Read acceptance criteria](requirements/meetings.md#meet-11-start-recording-without-an-issue) · [045 · Notetaker](../design/Runhall.html#s125) · [048 · Live transcript · New meeting · 00:08](../design/Runhall.html#s1487) · [051 · Paused recording · New meeting · 00:08](../design/Runhall.html#s1488) · [050 · Live transcript · New meeting · 00:18](../design/Runhall.html#s1493) · [052 · Saved meeting · New meeting · 00:18](../design/Runhall.html#s1495) · [038 · BIL-42 · Checkout retries · Meeting transcript · 00:18](../design/Runhall.html#s404)

**Coverage limit.** The sample matches BIL-42. Ambiguous matches, input denial and corrections are acceptance cases.

### MEET-12 Capture both sides of a remote meeting

[Read acceptance criteria](requirements/meetings.md#meet-12-capture-both-sides-of-a-remote-meeting) · [047 · Record meeting · BIL-42](../design/Runhall.html#s391) · [048 · Live transcript · BIL-42 · 00:08](../design/Runhall.html#s392) · [051 · Paused · BIL-42 · 00:08](../design/Runhall.html#s393)

**Coverage limit.** The walkthrough simulates microphone input. The system audio picker, separate meters and missing-source recovery are absent.

### MEET-13 Remove temporary meeting audio

[Read acceptance criteria](requirements/meetings.md#meet-13-remove-temporary-meeting-audio) · [055 · Transcribe supplied audio](../design/Runhall.html#s136) · [052 · Transcript · BIL-42 · 00:18](../design/Runhall.html#s400)

**Coverage limit.** Upload and saved text illustrate the endpoints. The retry deadline, deletion status and provider cleanup are unmodeled.

### MEET-14 Process a transcript with the meeting agent

[Read acceptance criteria](requirements/meetings.md#meet-14-process-a-transcript-with-the-meeting-agent) · [052 · Transcript · BIL-42 · 00:18](../design/Runhall.html#s400) · [057 · Pilot review](../design/Runhall.html#s128) · [060 · Send the deck](../design/Runhall.html#s129)

**Coverage limit.** Example actions are scripted. Agent processing and retry from a saved revision remain to be designed.

## Autonomous work and loops

### RUN-1 Act by default

[Read acceptance criteria](requirements/automation.md#run-1-act-by-default) · [107 · Automations](../design/Runhall.html#s163) · [134 · Deal details](../design/Runhall.html#s176) · [120 · Delivery receipt](../design/Runhall.html#s167) · [202 · Gmail disconnected](../design/Runhall.html#s202) · [203 · Restore a connection](../design/Runhall.html#s203) · [109 · Automation editor](../design/Runhall.html#s255) · [117 · Configure a step](../design/Runhall.html#s264) · [130 · Northstar · Follow-up](../design/Runhall.html#s309)

### RUN-2 Run on a cadence

[Read acceptance criteria](requirements/automation.md#run-2-run-on-a-cadence) · [118 · Schedule](../design/Runhall.html#s164) · [117 · Configure a step](../design/Runhall.html#s261) · [109 · Automation editor](../design/Runhall.html#s257) · [107 · Automations](../design/Runhall.html#s1418) · [109 · Automation editor](../design/Runhall.html#s1424)

**Coverage limit.** The schedule and execution target are illustrated. Designating the automation owner and routing new threads to that person remain to be shown.

### RUN-3 React to signals

[Read acceptance criteria](requirements/automation.md#run-3-react-to-signals) · [119 · Northstar reply listener](../design/Runhall.html#s166) · [200 · One passage shared](../design/Runhall.html#s200) · [201 · Following thread 41](../design/Runhall.html#s201) · [008 · Later](../design/Runhall.html#s144) · [060 · Meeting action](../design/Runhall.html#s129) · [110 · Workflow graph](../design/Runhall.html#s315)

### RUN-4 Delegate a goal

[Read acceptance criteria](requirements/automation.md#run-4-delegate-a-goal) · [142 · Projects](../design/Runhall.html#s159) · [143 · Ship billing v2](../design/Runhall.html#s160) · [144 · Engineering resumed](../design/Runhall.html#s161) · [028 · Billing release brief](../design/Runhall.html#s113) · [110 · Workflow graph](../design/Runhall.html#s316)

### RUN-5 Check the real outcome

[Read acceptance criteria](requirements/automation.md#run-5-check-the-real-outcome) · [075 · Run interrupted](../design/Runhall.html#s86) · [120 · Delivery receipt](../design/Runhall.html#s167) · [136 · Pilot booked](../design/Runhall.html#s177)

### RUN-6 Choose exceptions

[Read acceptance criteria](requirements/automation.md#run-6-choose-exceptions) · [121 · Optional reviews](../design/Runhall.html#s168) · [122 · Send the Acme introduction?](../design/Runhall.html#s171) · [123 · Introduction sent](../design/Runhall.html#s172)

### RUN-7 Edit a workflow on a canvas

[Read acceptance criteria](requirements/automation.md#run-7-edit-a-workflow-on-a-canvas) · [107 · Automations](../design/Runhall.html#s163) · [108 · Automation templates](../design/Runhall.html#s254) · [111 · New automation](../design/Runhall.html#s267) · [113 · Preview workflow](../design/Runhall.html#s270) · [109 · Automation editor](../design/Runhall.html#s255) · [117 · Configure a step](../design/Runhall.html#s261) · [112 · Add a step](../design/Runhall.html#s268) · [110 · Workflow graph](../design/Runhall.html#s259)

### RUN-8 Trace a test and inspect past runs

[Read acceptance criteria](requirements/automation.md#run-8-trace-a-test-and-inspect-past-runs) · [109 · Automation editor](../design/Runhall.html#s255) · [114 · Test run · Warm lead](../design/Runhall.html#s256) · [115 · Test output](../design/Runhall.html#s266) · [117 · Configure a step](../design/Runhall.html#s265) · [116 · Run history · Warm lead follow-up](../design/Runhall.html#s260) · [120 · Delivery receipt](../design/Runhall.html#s319) · [075 · Run interrupted](../design/Runhall.html#s86) · [202 · Gmail disconnected](../design/Runhall.html#s202)

## CRM, sales and workflow templates

### BIZ-1 Maintain a lightweight CRM

[Read acceptance criteria](requirements/business.md#biz-1-maintain-a-lightweight-crm) · [124 · Companies](../design/Runhall.html#s173) · [126 · Company details](../design/Runhall.html#s174) · [135 · Deal stage aligned](../design/Runhall.html#s175) · [129 · Northstar · Activity](../design/Runhall.html#s308) · [125 · CRM · Contacts](../design/Runhall.html#s271) · [127 · Contact details](../design/Runhall.html#s280) · [134 · Deal details](../design/Runhall.html#s176)

### BIZ-2 Follow up on warm leads

[Read acceptance criteria](requirements/business.md#biz-2-follow-up-on-warm-leads) · [134 · Deal details](../design/Runhall.html#s176) · [136 · Pilot booked](../design/Runhall.html#s177) · [137 · Outreach stopped](../design/Runhall.html#s178) · [131 · Deals](../design/Runhall.html#s274) · [109 · Automation editor](../design/Runhall.html#s255) · [130 · Northstar · Follow-up](../design/Runhall.html#s309)

### BIZ-3 Publish from real work

[Read acceptance criteria](requirements/business.md#biz-3-publish-from-real-work) · [145 · Launch campaign](../design/Runhall.html#s179) · [146 · May product update](../design/Runhall.html#s180) · [006 · Opportunity](../design/Runhall.html#s7)

### BIZ-4 Review strategy

[Read acceptance criteria](requirements/business.md#biz-4-review-strategy) · [147 · Where should we spend Friday?](../design/Runhall.html#s181) · [148 · Friday is reserved for demos](../design/Runhall.html#s182)

### BIZ-5 Close the support loop

[Read acceptance criteria](requirements/business.md#biz-5-close-the-support-loop) · [149 · Checkout retry reports](../design/Runhall.html#s183) · [150 · Fix deployed](../design/Runhall.html#s184)

### BIZ-6 Spot delivery drift

[Read acceptance criteria](requirements/business.md#biz-6-spot-delivery-drift) · [151 · Is the second report included?](../design/Runhall.html#s185) · [152 · Second report added](../design/Runhall.html#s186)

### BIZ-7 Track outstanding invoices

[Read acceptance criteria](requirements/business.md#biz-7-track-outstanding-invoices) · [153 · Invoice 104](../design/Runhall.html#s187) · [154 · Invoice settled](../design/Runhall.html#s188)

### BIZ-8 Onboard a teammate

[Read acceptance criteria](requirements/business.md#biz-8-onboard-a-teammate) · [187 · You’re on the team](../design/Runhall.html#s68) · [155 · Welcome, Noor](../design/Runhall.html#s189) · [156 · Noor is ready](../design/Runhall.html#s190)

### BIZ-9 Browse companies and contacts

[Read acceptance criteria](requirements/business.md#biz-9-browse-companies-and-contacts) · [124 · Companies](../design/Runhall.html#s173) · [125 · CRM · Contacts](../design/Runhall.html#s271) · [128 · Add company](../design/Runhall.html#s307) · [126 · Company details](../design/Runhall.html#s174) · [129 · Northstar · Activity](../design/Runhall.html#s308) · [127 · Contact details](../design/Runhall.html#s305)

### BIZ-10 Manage deals in a sales table

[Read acceptance criteria](requirements/business.md#biz-10-manage-deals-in-a-sales-table) · [131 · Deals](../design/Runhall.html#s274) · [133 · Add deal](../design/Runhall.html#s306) · [132 · Sales · Change stage](../design/Runhall.html#s278) · [134 · Deal details](../design/Runhall.html#s310) · [130 · Northstar · Follow-up](../design/Runhall.html#s309)

## Connectors and MCP

### LINK-1 Connect Gmail

[Read acceptance criteria](requirements/integrations.md#link-1-connect-gmail) · [195 · Connections](../design/Runhall.html#s11) · [199 · Gmail](../design/Runhall.html#s199) · [200 · One passage shared](../design/Runhall.html#s200) · [201 · Following thread 41](../design/Runhall.html#s201) · [120 · Delivery receipt](../design/Runhall.html#s167) · [202 · Gmail disconnected](../design/Runhall.html#s202)

### LINK-2 Track Google Calendar

[Read acceptance criteria](requirements/integrations.md#link-2-track-google-calendar) · [205 · Google Calendar](../design/Runhall.html#s205) · [139 · Move Tuesday’s kickoff](../design/Runhall.html#s157) · [204 · Reconciliation complete](../design/Runhall.html#s204)

### LINK-3 Connect GitHub

[Read acceptance criteria](requirements/integrations.md#link-3-connect-github) · [206 · GitHub](../design/Runhall.html#s206) · [144 · Engineering resumed](../design/Runhall.html#s161) · [149 · Checkout retry reports](../design/Runhall.html#s183) · [038 · Issue details](../design/Runhall.html#s350)

### LINK-4 Use a user-configured tool in a workflow

[Read acceptance criteria](requirements/integrations.md#link-4-use-a-user-configured-tool-in-a-workflow) · [207 · Map a tool to June](../design/Runhall.html#s207) · [208 · Choose a compatible tool](../design/Runhall.html#s208) · [209 · Tool test succeeded](../design/Runhall.html#s209) · [210 · Tool needs attention](../design/Runhall.html#s210)

### LINK-5 Equip agents through MCP

[Read acceptance criteria](requirements/integrations.md#link-5-equip-agents-through-mcp) · [196 · Add MCP server](../design/Runhall.html#s16) · [197 · Preview access](../design/Runhall.html#s17) · [207 · Map a tool to June](../design/Runhall.html#s207) · [209 · Tool test succeeded](../design/Runhall.html#s209) · [210 · Tool needs attention](../design/Runhall.html#s210)

### LINK-6 Expose memory through MCP

[Read acceptance criteria](requirements/integrations.md#link-6-expose-memory-through-mcp) · [211 · Company brain MCP](../design/Runhall.html#s211) · [028 · Billing release brief](../design/Runhall.html#s113)

### LINK-7 Recover after disconnection

[Read acceptance criteria](requirements/integrations.md#link-7-recover-after-disconnection) · [198 · Connection health](../design/Runhall.html#s198) · [202 · Gmail disconnected](../design/Runhall.html#s202) · [203 · Restore a connection](../design/Runhall.html#s203) · [204 · Reconciliation complete](../design/Runhall.html#s204) · [033 · Source coverage](../design/Runhall.html#s120)

### LINK-8 Connect a local harness to the workspace gateway

[Read acceptance criteria](requirements/integrations.md#link-8-connect-a-local-harness-to-the-workspace-gateway) · [195 · Connections](../design/Runhall.html#s11) · [097 · Desktop · Local harnesses](../design/Runhall.html#s1016) · [098 · Desktop · Harness integration](../design/Runhall.html#s1019) · [098 · Desktop · Harness integration](../design/Runhall.html#s1020) · [097 · Desktop · Local harnesses](../design/Runhall.html#s1017) · [244 · Available tools](../design/Runhall.html#s1025) · [245 · Desktop · Activity](../design/Runhall.html#s1028) · [097 · Desktop · Local harnesses](../design/Runhall.html#s1018) · [100 · Connected device](../design/Runhall.html#s677) · [098 · Desktop · Harness integration](../design/Runhall.html#s1446) · [097 · Desktop · Local harnesses](../design/Runhall.html#s1448) · [245 · Desktop · Activity](../design/Runhall.html#s1450)

### LINK-9 Keep personal connections private

[Read acceptance criteria](requirements/integrations.md#link-9-keep-personal-connections-private) · [195 · Connections](../design/Runhall.html#s11) · [202 · Gmail disconnected](../design/Runhall.html#s202) · [203 · Restore a connection](../design/Runhall.html#s203)

**Coverage limit.** Disconnection and recovery are shown. The prototype does not enforce separate private and shared accounts.

### LINK-10 Choose a connection for each agent tool

[Read acceptance criteria](requirements/integrations.md#link-10-choose-a-connection-for-each-agent-tool) · [070 · Chat options](../design/Runhall.html#s36) · [071 · Agent settings](../design/Runhall.html#s44) · [195 · Connections](../design/Runhall.html#s11) · [118 · Schedule](../design/Runhall.html#s164)

**Coverage limit.** These views locate the controls. The per-connector choice, effective sender preview and dedicated account failure state still need design.

### LINK-11 Set default connections for shared work

[Read acceptance criteria](requirements/integrations.md#link-11-set-default-connections-for-shared-work) · [179 · Workspace settings](../design/Runhall.html#s56) · [195 · Connections](../design/Runhall.html#s11) · [071 · Agent settings](../design/Runhall.html#s44)

**Coverage limit.** Workspace defaults, inherited accounts and invalidating stale senders still need design.

## Inference and personal clients

### MODEL-1 Bring an endpoint

[Read acceptance criteria](requirements/providers.md#model-1-bring-an-endpoint) · [226 · Models and spending](../design/Runhall.html#s220) · [227 · Company endpoint](../design/Runhall.html#s232) · [228 · Endpoint test](../design/Runhall.html#s221) · [084 · Host details](../design/Runhall.html#s683)

### MODEL-2 Account for usage

[Read acceptance criteria](requirements/providers.md#model-2-account-for-usage) · [229 · Usage by job](../design/Runhall.html#s223) · [230 · Provider quota exhausted](../design/Runhall.html#s224) · [089 · Execution environments · Run history](../design/Runhall.html#s704) · [090 · Interrupted run](../design/Runhall.html#s709) · [091 · Confirm company billing](../design/Runhall.html#s706) · [092 · Resumed on company credits](../design/Runhall.html#s707)

### MODEL-3 Use a personal client

[Read acceptance criteria](requirements/providers.md#model-3-use-a-personal-client) · [231 · Companion access](../design/Runhall.html#s225) · [080 · Execution environments](../design/Runhall.html#s615) · [085 · Device details](../design/Runhall.html#s685) · [100 · Connected device](../design/Runhall.html#s677) · [081 · Choose where to run](../design/Runhall.html#s620) · [083 · Atlas · Local run in progress](../design/Runhall.html#s738) · [106 · Companion · Atlas running on MacBook](../design/Runhall.html#s739) · [082 · Run result](../design/Runhall.html#s621) · [096 · Teammate reply · Execution](../design/Runhall.html#s715)

### MODEL-4 Run it independently

[Read acceptance criteria](requirements/providers.md#model-4-run-it-independently) · [180 · Create a company](../design/Runhall.html#s57) · [181 · Welcome to Forma Labs](../design/Runhall.html#s58)

The same first-run wizard applies to self-hosted and managed installations. Deployment is outside workspace settings.

### MODEL-5 Offer managed hosting

[Read acceptance criteria](requirements/providers.md#model-5-offer-managed-hosting) · [180 · Create a company](../design/Runhall.html#s57) · [181 · Welcome to Forma Labs](../design/Runhall.html#s58) · [179 · Workspace settings](../design/Runhall.html#s56)

The same first-run wizard applies to self-hosted and managed installations. Deployment is outside workspace settings.

### MODEL-6 Pair an execution environment

[Read acceptance criteria](requirements/providers.md#model-6-pair-an-execution-environment) · [179 · Workspace settings](../design/Runhall.html#s56) · [064 · Agent roster](../design/Runhall.html#s10) · [195 · Connections](../design/Runhall.html#s11) · [226 · Models and spending](../design/Runhall.html#s220) · [080 · Execution environments](../design/Runhall.html#s615) · [085 · Device details](../design/Runhall.html#s685) · [086 · Pair a device](../design/Runhall.html#s670) · [099 · Confirm pairing](../design/Runhall.html#s673) · [100 · Connected device](../design/Runhall.html#s675) · [101 · Companion · Use your ChatGPT plan](../design/Runhall.html#s678) · [102 · ChatGPT plan connected](../design/Runhall.html#s679) · [103 · Open Claude Code](../design/Runhall.html#s680) · [105 · Companion · Disconnect this device?](../design/Runhall.html#s681) · [104 · Claude Code opened](../design/Runhall.html#s682) · [084 · Host details](../design/Runhall.html#s683) · [094 · Disconnect Mira’s MacBook](../design/Runhall.html#s713)

### MODEL-7 Choose where an agent runs

[Read acceptance criteria](requirements/providers.md#model-7-choose-where-an-agent-runs) · [069 · Agent chat](../design/Runhall.html#s30) · [071 · Agent settings](../design/Runhall.html#s47) · [080 · Execution environments](../design/Runhall.html#s615) · [087 · Workspace defaults](../design/Runhall.html#s689) · [095 · Sales automation · Execution](../design/Runhall.html#s714) · [096 · Teammate reply · Execution](../design/Runhall.html#s715) · [083 · Atlas · Local run in progress](../design/Runhall.html#s738) · [106 · Companion · Atlas running on MacBook](../design/Runhall.html#s739) · [081 · Choose where to run](../design/Runhall.html#s616) · [082 · Run result](../design/Runhall.html#s617) · [088 · Agent defaults](../design/Runhall.html#s692) · [176 · Workspace environments](../design/Runhall.html#s716) · [177 · Local or server result](../design/Runhall.html#s718)

### MODEL-8 Recover an interrupted run

[Read acceptance criteria](requirements/providers.md#model-8-recover-an-interrupted-run) · [089 · Execution environments · Run history](../design/Runhall.html#s704) · [085 · Device details](../design/Runhall.html#s688) · [090 · Interrupted run](../design/Runhall.html#s705) · [091 · Confirm company billing](../design/Runhall.html#s706) · [092 · Resumed on company credits](../design/Runhall.html#s707) · [093 · Waiting to resume](../design/Runhall.html#s708)

### MODEL-9 Choose an environment for a thread

[Read acceptance criteria](requirements/providers.md#model-9-choose-an-environment-for-a-thread) · [072 · New thread](../design/Runhall.html#s80) · [072 · New thread](../design/Runhall.html#s928) · [072 · New thread](../design/Runhall.html#s926) · [073 · Thread conversation](../design/Runhall.html#s927) · [081 · Choose where to run](../design/Runhall.html#s630)

### MODEL-10 Use the full workspace on macOS

[Read acceptance criteria](requirements/providers.md#model-10-use-the-full-workspace-on-macos) · [001 · Inbox](../design/Runhall.html#s0) · [100 · Companion · Mira’s MacBook · Connected](../design/Runhall.html#s677) · [097 · Desktop · Mira’s MacBook · Harnesses](../design/Runhall.html#s1016) · [047 · Record meeting · BIL-42](../design/Runhall.html#s391)

**Coverage limit.** The companion frames show device and harness controls. Full web navigation inside Electron and native capture are requirements beyond these frames.

### MODEL-11 Share a finished private conversation

[Read acceptance criteria](requirements/providers.md#model-11-share-a-finished-private-conversation) · [082 · Run result](../design/Runhall.html#s617) · [072 · New thread](../design/Runhall.html#s80) · [073 · Thread conversation](../design/Runhall.html#s81)

**Coverage limit.** These views show a result and a thread. The stopped-run check, review of permitted messages and independent shared copy are new requirements.

## Memory quality and operational reliability

These engineering checks refer to the product screens they evaluate. The acceptance criteria define the measurements.

### QUAL-1 Measure grounded recall

[Read acceptance criteria](requirements/quality.md#qual-1-measure-grounded-recall) · [017 · Company brain · Home](../design/Runhall.html#s24) · [019 · Answer with sources](../design/Runhall.html#s26) · [025 · Release review](../design/Runhall.html#s110)

### QUAL-2 Measure action quality

[Read acceptance criteria](requirements/quality.md#qual-2-measure-action-quality) · [052 · Saved transcript](../design/Runhall.html#s400) · [005 · Meeting action](../design/Runhall.html#s6)

### QUAL-3 Keep memory responsive

[Read acceptance criteria](requirements/quality.md#qual-3-keep-memory-responsive) · [018 · Research in progress](../design/Runhall.html#s25) · [019 · Answer with sources](../design/Runhall.html#s26)

### QUAL-4 Forget a source

[Read acceptance criteria](requirements/quality.md#qual-4-forget-a-source) · [017 · Company brain · Home](../design/Runhall.html#s218) · [219 · Trash](../design/Runhall.html#s219)

### QUAL-5 Recover after interruption

[Read acceptance criteria](requirements/quality.md#qual-5-recover-after-interruption) · [075 · Run interrupted](../design/Runhall.html#s86) · [120 · Delivery receipt](../design/Runhall.html#s167)

## Reusable and improving skills

### SKILL-1 Install a skill

[Read acceptance criteria](requirements/skills.md#skill-1-install-a-skill) · [212 · Skills](../design/Runhall.html#s191) · [213 · Install meeting actions v3](../design/Runhall.html#s192) · [214 · Meeting actions v3 installed](../design/Runhall.html#s193) · [210 · Tool needs attention](../design/Runhall.html#s210) · [195 · Connections](../design/Runhall.html#s11) · [237 · Configure skill](../design/Runhall.html#s233) · [237 · Configure skill](../design/Runhall.html#s1443) · [238 · Skill version preview](../design/Runhall.html#s234) · [237 · Configure skill](../design/Runhall.html#s1445)

### SKILL-2 Improve from outcomes

[Read acceptance criteria](requirements/skills.md#skill-2-improve-from-outcomes) · [215 · Shorter introductions](../design/Runhall.html#s194) · [216 · Compare skill versions](../design/Runhall.html#s195) · [217 · Warm follow-up history](../design/Runhall.html#s196)

### SKILL-3 Roll back learning

[Read acceptance criteria](requirements/skills.md#skill-3-roll-back-learning) · [217 · Warm follow-up history](../design/Runhall.html#s196) · [218 · Version 3 restored](../design/Runhall.html#s197) · [120 · Delivery receipt](../design/Runhall.html#s167)

## Projects, issues and calendar

### WORK-1 Track real work

[Read acceptance criteria](requirements/work.md#work-1-track-real-work) · [035 · Board](../design/Runhall.html#s9) · [036 · Issue list](../design/Runhall.html#s152) · [041 · Change status](../design/Runhall.html#s153) · [043 · Waiting for the deck](../design/Runhall.html#s154) · [044 · Ana just completed this task](../design/Runhall.html#s155) · [063 · Delegated action](../design/Runhall.html#s134) · [038 · Issue details](../design/Runhall.html#s350) · [037 · Issues in the brain](../design/Runhall.html#s330) · [035 · Board · By project](../design/Runhall.html#s1585) · [035 · Filter · Issue board](../design/Runhall.html#s1568) · [036 · List · By status · Billing v2](../design/Runhall.html#s1608)

### WORK-2 Plan time

[Read acceptance criteria](requirements/work.md#work-2-plan-time) · [138 · Calendar](../design/Runhall.html#s156) · [141 · Calendar filters](../design/Runhall.html#s162) · [139 · Move Tuesday’s kickoff](../design/Runhall.html#s157) · [140 · Northstar calendar](../design/Runhall.html#s158)

### WORK-3 Track objectives

[Read acceptance criteria](requirements/work.md#work-3-track-objectives) · [142 · Projects](../design/Runhall.html#s159) · [147 · Where should we spend Friday?](../design/Runhall.html#s181) · [148 · Friday is reserved for demos](../design/Runhall.html#s182) · [145 · Launch campaign](../design/Runhall.html#s179) · [249 · Project details](../design/Runhall.html#s1565)

### WORK-4 Open and discuss a company issue

[Read acceptance criteria](requirements/work.md#work-4-open-and-discuss-a-company-issue) · [035 · Board](../design/Runhall.html#s9) · [036 · Issue list](../design/Runhall.html#s152) · [042 · New issue](../design/Runhall.html#s390) · [041 · Change status](../design/Runhall.html#s386) · [038 · Issue details](../design/Runhall.html#s385) · [039 · Comment on issue](../design/Runhall.html#s341) · [047 · Recording setup](../design/Runhall.html#s391) · [239 · BIL-42 · Priority](../design/Runhall.html#s1875) · [038 · BIL-42 · Medium priority](../design/Runhall.html#s1874)

### WORK-5 Delegate with an agent mention

[Read acceptance criteria](requirements/work.md#work-5-delegate-with-an-agent-mention) · [038 · Issue details](../design/Runhall.html#s350) · [240 · Mention an agent](../design/Runhall.html#s787) · [039 · Comment on issue](../design/Runhall.html#s800) · [038 · Issue details](../design/Runhall.html#s801) · [241 · Issue session](../design/Runhall.html#s802) · [241 · Issue session](../design/Runhall.html#s803) · [239 · Issue options](../design/Runhall.html#s744)

### WORK-6 Bring project work together

[Read acceptance criteria](requirements/work.md#work-6-bring-project-work-together) · [142 · Projects](../design/Runhall.html#s159) · [249 · Project details](../design/Runhall.html#s1559) · [249 · Project details](../design/Runhall.html#s1562) · [249 · Project details](../design/Runhall.html#s1561) · [126 · Company details](../design/Runhall.html#s174) · [038 · Issue details](../design/Runhall.html#s340) · [142 · Projects · My projects](../design/Runhall.html#s1848) · [142 · New project](../design/Runhall.html#s1851) · [249 · Northstar · List](../design/Runhall.html#s1852) · [249 · Billing v2 · Pages](../design/Runhall.html#s1856) · [249 · Northstar · Updates](../design/Runhall.html#s1854) · [250 · Personal · Projects](../design/Runhall.html#s1867)

### WORK-7 Create a project with a Brain home

[Read acceptance criteria](requirements/work.md#work-7-create-a-project-with-a-brain-home) · [142 · Projects](../design/Runhall.html#s159) · [142 · New project](../design/Runhall.html#s1851) · [249 · Mobile launch · Project](../design/Runhall.html#s1861) · [142 · Projects · Created](../design/Runhall.html#s1850) · [249 · Northstar · Link a page](../design/Runhall.html#s1560) · [249 · Northstar · Page linked](../design/Runhall.html#s1561) · [017 · Finance handbook](../design/Runhall.html#s1496)

**Coverage limit.** The creation and linking paths are scripted separately. Automatic creation of the home and retry behavior need implementation tests.

### WORK-8 Review progress across projects

[Read acceptance criteria](requirements/work.md#work-8-review-progress-across-projects) · [142 · Projects](../design/Runhall.html#s159) · [142 · Projects · My projects](../design/Runhall.html#s1848) · [142 · Projects · At risk](../design/Runhall.html#s1849) · [249 · Billing v2 · Project](../design/Runhall.html#s1562) · [249 · Billing v2 · Updates](../design/Runhall.html#s1857) · [249 · Billing v2 · List](../design/Runhall.html#s1855)

**Coverage limit.** Milestone editing and health computation are outside the scripted examples.

### WORK-9 Organize issues across projects

[Read acceptance criteria](requirements/work.md#work-9-organize-issues-across-projects) · [042 · New issue](../design/Runhall.html#s390) · [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350) · [249 · Billing v2 · List](../design/Runhall.html#s1855) · [249 · Northstar · List](../design/Runhall.html#s1852) · [035 · Board · By project](../design/Runhall.html#s1585)

**Coverage limit.** The prototype shows a single project per issue. Optional membership and secondary links extend the design.

### WORK-10 Filter and group the issue view

[Read acceptance criteria](requirements/work.md#work-10-filter-and-group-the-issue-view) · [035 · Issue board](../design/Runhall.html#s9) · [035 · Group by · Issue board](../design/Runhall.html#s1569) · [035 · Board · By project](../design/Runhall.html#s1585) · [036 · List · By project](../design/Runhall.html#s1620) · [035 · Filter · Issue board](../design/Runhall.html#s1568) · [035 · Board · By status · Billing v2](../design/Runhall.html#s1573) · [036 · List · By status · Billing v2](../design/Runhall.html#s1608)

### WORK-11 Update an issue in context

[Read acceptance criteria](requirements/work.md#work-11-update-an-issue-in-context) · [038 · BIL-42 · Checkout retries](../design/Runhall.html#s350) · [239 · BIL-42 · Priority](../design/Runhall.html#s1875) · [038 · BIL-42 · Medium priority](../design/Runhall.html#s1874) · [041 · BIL-42 · Checkout retries · Change status](../design/Runhall.html#s386) · [038 · BIL-42 · Checkout retries · Waiting](../design/Runhall.html#s385) · [044 · Ana just completed this task](../design/Runhall.html#s155)

**Coverage limit.** The arrow controls illustrate adjacent issues. Preserving arbitrary filtered return paths and concurrent edits requires stateful tests.
