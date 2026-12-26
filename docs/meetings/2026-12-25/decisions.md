# FigCraft review · 25 December 2026

FigCraft comments 12–49 refine the [initial discovery decisions](../2026-12-24/decisions.md). The [walkthrough](../../PROTOTYPE.md) uses fictional accounts and scripted responses.

## TEAM

The requirements review confirms that work is shared by default, with private threads and individual page and agent restrictions available from day one. This supersedes the earlier suggestion to defer finer permissions.

Comment 37 keeps role changes on the person in Teammates. Page access belongs on a document. Agent settings can narrow which permitted pages that agent uses.

Comment 12 removes agent ownership labels from the [teammate list](../../requirements/team.md#team-7-manage-teammates-and-invitations). Keep workspace roles visible. Agent ownership remains available in the agent roster. Comments 22, 23 and 31 keep Teammates focused on people, with filters for role and invitation status. Comments 30 and 34 remove test plans from the product and group workspace settings by task.

## AGENT

The later review allows multiple owners of a shared thread. An eligible teammate can [assign themselves](../../requirements/agents.md#agent-12-join-a-shared-thread-as-a-co-owner) alongside existing owners. [Reassignment](../../requirements/agents.md#agent-10-transfer-responsibility-for-a-thread) is available during a cloud run. A private subscription thread never admits teammates. After a confirmed stop, an owner may share permitted content separately. Ownership confers no provider access, even after the job ends. See the [terms review](../../research/providers.md#thread-ownership-and-personal-subscriptions).

The founder distinguishes thread ownership from agent configuration and execution rights. Asking a colleague in a thread does not itself transfer ownership. Access to an agent and the pages that agent can read are separate controls.

Comment 19 supersedes the earlier header placement. [Settle](../../requirements/agents.md#agent-9-organize-shared-threads) lives on the thread row only. Comments 18, 21 and 27 specify automatic names, a model picker beside the device and a consistent layout across workspaces. The [agent menu](../../requirements/agents.md#agent-7-configure-an-existing-agent-from-chat) opens over the current conversation and its thread list. Snoozing and settling still apply to all participants.

The founder superseded the comment 16 example that allowed Everyone on a personal subscription. [Thread mode](../../requirements/agents.md#agent-8-start-a-company-or-private-thread) now separates Shared and Only me. Only shared conversations support multiple owners. A private spinoff of a company agent stays private.

## MODEL

The founder adopted the [T3 Code approach for Codex](../../research/t3-codex.md). Drive Codex App Server on the paired Mac behind the same Runhall chat, decision inbox and workspace MCP gateway as Claude Code. Prioritize Sign in with ChatGPT with explicit plan consent for eligible personal use. Keep the provider protocol separate from authentication. Commercial and hosted plan access requires separate eligibility review. Workspace API billing remains the default for company jobs and the only option for shared threads.

The founder chose [T3 Code’s Claude integration pattern](../../research/t3-claude.md) for [personal execution](../../requirements/providers.md#model-3-use-a-personal-client). Keep the conversation in Runhall and drive the official Claude Code executable on the paired computer through Anthropic’s TypeScript Agent SDK. Claude owns authentication. The local process uses the existing workspace gateway. The provider’s conditions for allowing subscriptions in this integration still need confirmation. Shared threads remain workspace-funded.

The founder requires personal subscription runs to stay private and wants sharing available after the run stops. Shared runs use workspace inference. The proposed [sharing flow](../../requirements/providers.md#model-11-share-a-finished-private-conversation) publishes a reviewed copy for fresh workspace execution. [Source review](../../research/thread-sharing.md) confirms idle thread moves in T3 Code and read-only snapshots in Codex. General migration between devices remains outside the proposed initial scope.

The [desktop app](../../requirements/providers.md#model-10-use-the-full-workspace-on-macos) uses Electron and offers the whole web experience plus native capabilities. The first target is macOS only. Windows is a later candidate. [T3 Code](../../research/integrations.md#macos-desktop-and-t3-code) is a reference for sharing the client and exposing desktop features.

Comments 40–43 remove workspace export, restore, server setup and managed hosting from Settings. First run has a separate workspace wizard. Both deployment options remain proposed.

Comments 14 and 16 tie [usage to the environment](../../requirements/providers.md#model-7-choose-where-an-agent-runs). A [personal computer](../../requirements/providers.md#model-3-use-a-personal-client) uses its owner’s eligible subscription. Company servers and Runhall Cloud use workspace API credentials. Show the effective host to each [thread participant](../../requirements/providers.md#model-9-choose-an-environment-for-a-thread). An interrupted personal request waits for the owner to choose whether to continue on a server.

## DEC

After the [Conductor review](../../research/conductor.md), the founder declined a separate follower role. Existing access controls determine who can see shared work. Owners receive its requests. Viewing a thread requires no follow action and does not assign ownership.

Requests originate in agent threads. The human starter or the recurring automation’s designated owner starts as the owner. Every current co-owner sees the same open requests. [The first accepted answer](../../requirements/inbox.md#dec-4-resolve-once-across-teammates) removes the request from everyone’s inbox. On transfer, all unanswered and future requests follow the new ownership. An agent may also [flag a result worth reading](../../requirements/inbox.md#dec-8-read-a-result-without-making-a-decision) without asking a question. This expands the previous description of the inbox as requests only.

Comments 44–47 supersede the earlier shortcut list. Send and Later are the outcomes of a prepared reply. Edits and revisions stay on the card. Show keyboard and attention preferences as controls over the inbox. Use Later and History for the resulting states.

Comment 17 adds [Origin thread](../../requirements/inbox.md#dec-1-see-what-deserves-attention) to inbox cards and rows. A person can inspect the conversation before acting. The link respects the original workspace and audience.

Comment 26 focuses the oldest open decision and collapses the rest. The [Opsis demo](https://opsis.app/app-demo/?scene=home) pairs Tab with the prepared action, typing or Space with editing, ⌥ Tab with saving a draft, ⌘ L with Later, Esc with dismissal and ↓ with the queue. The ordering comes from this review. The walkthrough uses scripted edits and never records voice.

## MEET

Capture the microphone and [computer sound](../../requirements/meetings.md#meet-12-capture-both-sides-of-a-remote-meeting) through the browser wherever possible. Use the Mac app for full audio where the browser cannot provide it. Delete raw audio on successful transcription. Keep retryable failures for [at most 24 hours](../../requirements/meetings.md#meet-13-remove-temporary-meeting-audio). This resolves the input and retention questions from December 24.

Feed the saved transcript into a [meeting transcription agent](../../requirements/meetings.md#meet-14-process-a-transcript-with-the-meeting-agent). Keep the detailed behavior and the representation of commitments open. Internal outcomes and explicit delegation still apply.

Comment 35 starts capture immediately from New meeting. Match an issue after saving. Recording from an existing issue keeps that issue selected. This supersedes the earlier issue picker on entry.

Comments 24 and 25 move meeting creation to Notetaker and keep Graph view in the brain header. Issue navigation stays on the board. The recording flow still supports starting from a ticket.

## RUN

A [recurring automation](../../requirements/automation.md#run-2-run-on-a-cadence) must have a designated owner for threads it starts. Losing a required connection breaks the dependent workflow step. A scheduled send cannot fall back to another member’s address.

Comment 20 scopes automations to a device. Show the target on each row, allow filtering, and carry the selected environment through creation, preview and execution. The proposed offline behavior is to wait for the owner’s device.

## LINK

The Conductor discussion reaffirmed [one workspace gateway](../../requirements/integrations.md#link-8-connect-a-local-harness-to-the-workspace-gateway) for harnesses and tools. The founder wants to support use of the official Claude Code application directly. The [native launch option](../../research/providers.md#using-claude-code-directly) remains an alternative to the [integrated chat decision](decisions.md#model).

The latest review supersedes automatic use of the session owner’s credentials in shared threads. All tools go through the MCP gateway. Only private work may use personal accounts. Shared work uses an [agent-specific company account](../../requirements/integrations.md#link-10-choose-a-connection-for-each-agent-tool) or a [workspace default](../../requirements/integrations.md#link-11-set-default-connections-for-shared-work). The proposed precedence is explicit override first, inheritance only when unset, and failure when the selected connection is unavailable.

If Mira starts a shared request and Jay chooses Send, the draft already names the company sender. Neither person supplies their personal Gmail. The same applies to shared schedules and after thread transfer. The initiator and responder remain attributable.

Comment 28 and the founder’s follow-up put local integration management in Runhall Desktop. The three targets are **Codex, Claude Code and Gemini**. T3 Code is a reference for the desktop architecture. The prototype simulates detection, access review, activity and removal. Compatibility with each installed app still needs verification.

## SKILL

Comment 29 makes skill configuration discoverable under Connections. The example edits Meeting actions, changes its agent access and previews a new version before publishing it.

## MEM

Comments 32 and 33 keep Data and privacy focused on source permissions, removal and retention. The private availability check now sits in Google Calendar’s rescheduling flow. Only the proposed time enters the draft.

Comments 36–39 replace the default query screen and central privacy section. Open the brain on a Markdown home page with Meetings and Issues links. Keep questions and graph exploration available. Manage readers on each page. Move a page to Trash from its menu and allow restoration for 30 days.

## WORK

The founder confirmed automatic creation of a project home in the brain and linking existing pages. Issues may have one primary project, optional links to other projects or no project at all. The proposed grouping rule counts an issue once under its primary project.

Comments 48–49 replace the standalone Objectives page with a project view. The initial audience is a startup or agency with five to ten people setting up its first shared tools. The proposed project record ties together existing issues, meetings, pages, agents and customer records. A project can be internal. The project fields remain open for review.

The follow-up to comment 49 makes Projects a top-level sidebar destination alongside Issues. A project has an Overview, Issues, Resources and Updates. Grouping by project in Issues is a display choice. The [Linear review](../../research/README.md#new-interface-research) informed the board, list and property controls. Health, milestone counts and the example tabs are proposed for review.

## QUAL

The [non-functional requirements](../../NON_FUNCTIONAL.md) extend the five existing quality stories with measurable workloads and failure cases. Thresholds, machine profiles and recovery objectives are draft proposals. No production service or benchmark was evaluated.

## Requirements review

The founder asked for the whole [prototype](../../PROTOTYPE.md) to be represented in the [catalog](../../CATALOG.md). Pilot selection and feature implementation are outside this review. The [redacted notes](notes.md) distinguish the founder’s answers from design assumptions.

- **Product** — maintain stable story IDs, record clarified exceptions and identify screens that only approximate a requirement.
- **Design** — review automatic project homes, secondary issue links, restrictions on who can use an agent and eligible thread transfers.
- **Engineering** — after acceptance, map each criterion to a test and record results for the relevant quality targets. The current checks cover documentation and scripted navigation.

## Foundation slice

The founder asked to start building with the foundation proposed at the end of the discovery thread. That approves building [TEAM-1](../../requirements/team.md#team-1-start-a-company), [TEAM-6](../../requirements/team.md#team-6-manage-company-settings), [TEAM-7](../../requirements/team.md#team-7-manage-teammates-and-invitations), [TEAM-8](../../requirements/team.md#team-8-remove-a-teammate-and-reassign-work), [TEAM-9](../../requirements/team.md#team-9-create-and-switch-workspaces), TEAM-10, [TEAM-11](../../requirements/team.md#team-11-keep-workspaces-isolated) and [TEAM-12](../../requirements/team.md#team-12-complete-first-run-setup) as far as they concern people and workspaces. The stories stay drafts until the founder accepts their criteria. Later slices still need approval.

The founder chose email and password sign-in for now. This replaces an earlier plan to sign in with emailed links and changes the sign-in help in [TEAM-7](../../requirements/team.md#team-7-manage-teammates-and-invitations) to a password reset. The founder then asked for email verification, so nobody can sign in before confirming their address.

The founder decided that the first person to sign up on a new installation becomes its admin. After that, only invited people can create an account unless the admin opens sign-ups in the settings.

The founder chose React Email for the emails Runhall sends. The templates are in `apps/api/src/emails`. The founder also wants every user screen and email sketched in FigCraft. These wireframes show the user flows and a rough idea of the app. The app does not have to match them, and the design will be reworked later.

These are engineering choices made while building. None came from the founder.

- **The confirmation link does not sign anyone in.** It confirms the address, and the person then signs in with their password. Otherwise the owner of an address could click a link for an account that someone else registered, and work in it while the other person still knows the password.
- **Completing a password reset also confirms the address.** The reset link reached the same inbox.
- **The first confirmed address claims the installation.** Claiming at sign-up would let a mistyped address lock everyone out. Whoever confirms first is the admin, so sign up before you make a new installation public.
- **An installation has one admin.** That role covers installation settings only. It gives no access to anyone’s workspace. It cannot be handed over yet.
- **Installation settings have their own page.** They apply to every workspace, so they stay out of [workspace settings](../../requirements/providers.md#model-4-run-it-independently).
- **An invited person needs no second email.** The invitation reached their inbox, so its link creates a confirmed account for that address even while sign-ups are closed. Without the link, the answer never says whether an address was invited.
- **Signing up never reveals that an address is taken.** The screen answers the same either way. The existing account gets an email instead.
- **Signing up again before confirming asks the inbox for a password.** The email links to a screen that sets the password and confirms the address. The password typed in the form never replaces the stored one, because the first or the second sign-up may come from someone who does not own the address.
- **A repeated request keeps what the first one did.** Creating a workspace again with other details is refused, and the form then creates a second one. Sending an invitation again keeps the role it has by then.
- **Emails to other people are limited.** One person can send 30 an hour, and 5 an hour to the same person. That leaves room to fill all 20 seats at once.
- **Joining takes the emailed link and an account with the invited address.** The link goes only to that inbox, so holding it proves control of the address. Admins never see the link. A password reset ends every open session, so the real owner of an address can take back an account someone else registered.
- **Mail is needed for new accounts, invitations and password resets.** Signing in to a confirmed account works without it.
- **A workspace URL uses its ID.** A readable address would have to be unique, and "already taken" would reveal that someone else's workspace exists. The workspace address field in the prototype is left out.
- **A workspace has exactly one owner.** After a transfer, the previous owner stays as an admin. Admins manage people and settings. Only the owner transfers ownership.
- **Invitations end with their sender’s access.** Removing an admin, or making them a member, withdraws the invitations they sent. Otherwise an admin could invite a second address and return through it. Sending an invitation again makes it the new sender’s.
- **Expired invitations free their seat.** Members and unexpired invitations count toward 20.
- **The sidebar lists only what works.** Other destinations appear as they are built.

Still open for the founder.

- How long a sign-in lasts and how an operator recovers access when email is down.

## Shared pages slice

The founder approved two things to start next. One is shared pages, which are Markdown pages a workspace can write, restrict and search. The other is a throwaway prototype comparing Mastra and Pi Durable, so the agent runtime is chosen before work on Ask starts. Ask itself is not approved.

This builds parts of [MEM-16](../../requirements/company-brain.md#mem-16-organize-linked-markdown-pages), [MEM-17](../../requirements/company-brain.md#mem-17-recover-a-deleted-page) and [TEAM-5](../../requirements/team.md#team-5-add-finer-read-permissions). The stories stay Draft. Links to Meetings and Issues, project homes, the graph and agent page access wait for the features they point to.

These defaults were chosen while building and need the founder’s review.

- The workspace owner can read every page, including restricted ones, and Visibility says so. Admins cannot.
- Anyone who can read a page can edit it, move it to Trash and restore it.
- The page’s creator can change who reads it. So can an owner or admin who can read it.
- A new page starts with the access rule of its parent.
- Deleting a page keeps its child pages. They move to the top level until the parent is restored.
- A page’s parent cannot be changed after creation.
- Opening a restricted page to more people also opens its earlier versions to them. Visibility says so.

The runtime prototype is finished. Its result is recorded under [Agent runtime](decisions.md#agent-runtime).

## Agent runtime

**The founder chose our own loop** on the Vercel AI SDK, behind Runhall’s thread record. Mastra and Pi Durable are not used. The [comparison](../../research/agents.md#prototype-comparison) has the evidence and its gaps.

The loop runs hosted work on the workspace’s key. Claude Code and Codex on a paired Mac keep their own loops and work behind the same record. The Claude Agent SDK is used only there.

The founder also asked about TanStack AI. It sits at the same level as the Vercel AI SDK and [could do this job](https://tanstack.com/ai/latest/docs/chat/agentic-cycle). The recommendation is to stay with the Vercel AI SDK. Our crash and access tests ran on it. TanStack AI [reached 1.0](https://tanstack.com/blog/tanstack-ai-1-0) on 23 October 2026 and has not been tested here. Changing later means replacing the loop and the conversation screen. The stored records do not depend on either SDK.

The founder asked for a [design for Ask](../../architecture/ask.md). Building it is not approved. The founder wants several model connections in one workspace, each with its own address and key. The existing test key may be used for checks with a real model. The founder rejected a first draft that checked citations in code as needless complexity. Sources come from the system prompt.

The founder then questioned the limit of 8 model requests or 2 minutes and asked for research into comparable products. The limit had no evidence and is withdrawn, together with running Ask inside an API request. The [research](../../research/agents.md#how-comparable-products-run-agents) led to a proposal for [durable agent runs](../../architecture/agent-runs.md) in a separate worker. Our own loop and prompt-only sources stay. The proposal awaits approval. Whether hosted agents get a sandbox for files and code is open.

The founder wants the full trace of a run kept for visibility and asked about pg-boss. The proposal now keeps every step when older ones are summarized for the model, and uses pg-boss to hand runs to workers instead of our own queue.

**The founder approved the Ask plan**, with durable runs, pg-boss, full traces and Vercel’s compaction code. Usage appears as money where the endpoint reports it and as tokens otherwise. [OpenRouter reports it](../../architecture/agent-runs.md#tokens-and-money). Sandboxes were proposed as the slice after Ask and are not decided.

## Screens

**The founder asked to go back to default shadcn** for the app and the wireframes, with consistent standard practices and Linear as the reference for navigation. shadcn had been configured, but every component was hand-made. The screens now use the default components and theme. [Screens](../../architecture/README.md#screens) has the rules.

These choices were made while building and need the founder’s review.

- Teammates is inside Settings. One person has a menu in the list instead of a screen.
- Search is a dialog that opens anywhere. A search no longer has an address to share.
- Changing who reads a page is a dialog named Share.
- The pages below Home stand beside it in the list.
- There is no dark theme yet.
- The “Runhall · User flows” page of the wireframes was redrawn from the running app. The older “Runhall · Workflows” page, which sketches features that are not built, keeps its look.

**The founder was not satisfied with default shadcn everywhere** and asked for four changes. The sidebar and the chat follow an earlier product of the founder, without its texts or brand. The chat runs on assistant-ui. The page editor brings over the experience of Scribe, the founder’s own open source editor, including its AI help. Pages are listed only inside Company brain, not in the main sidebar. Everything else keeps the default components.

These choices were made while building and need the founder’s review.

- Text is set in Inter, code in JetBrains Mono.
- The rail shows only areas that are built. Projects, Issues, CRM and the others from the wireframes join it when they are.
- What Ask did is one line that opens, instead of a list that stays open while it works.
- A message sent while Ask works stands in the thread, between the work before and after it.
- A page is open for writing at once and saves by itself. One person’s saves within ten minutes are one version in the history.
- A new page still waits for `Save page`, because its writer first chooses who can read it.
- Suggestions while writing are on until someone turns them off in their browser. They send the text near the caret to the model of Ask and use its budget.
- Underline, text alignment, merged cells and image upload from Scribe are left out, because Markdown cannot store them or nothing here keeps files. Its document chat and plan review can follow on top of the new chat.

## One kind of workspace

**The founder removed private workspaces.** Every workspace works the same way. Someone who wants to be alone does not invite anyone. This supersedes the proposal of 24 December and withdraws TEAM-10, whose ID is not used again. Existing private workspaces keep their content and can now invite people. **Only me** threads, personal connections and restricted pages stay.

## Pages like in Notion

**The founder asked for simpler pages**, with Notion as the reference.

- Focus mode, typewriter mode and the text sizes are gone. A browser can zoom.
- The wireframes no longer follow the product. They stay as an early sketch.
- A new page exists at once and saves by itself. This replaces `Save page` and the question who can read it. It starts with the readers of the page above it.
- **Visibility** beside the title opens who can read the page, and so does the menu of the page.
- The owner can create roles, such as Finance, in Settings. Choosing who can read a page only picks from them. A page can be open to everyone, or to selected roles and people.

- The formatting bar spans the page, between the path and the title.

These choices were made while building and need the founder’s review.

- Owner, Admin and Member still decide what someone can change. The new roles decide only what they can read.
- Only the owner manages roles. An admin cannot read restricted pages, and could otherwise join a role that can.
- A choice of readers applies at once, without a button to save it.
- Whoever chooses the readers stays one of them, so nobody locks themselves out by mistake.
- If the connection fails while a page is being added, an empty page can stay in the list.

## Buttons and the danger zone

**The founder asked for two rules.**

- A button with an important action has an icon beside its words. Cancel has none.
- Leaving and deleting a workspace sit together in a danger zone at the end of General.

These choices were made while building and need the founder’s review.

- Only the owner deletes a workspace, after typing its name. It is gone at once, for everyone, without a way back.
- The owner sees why they cannot leave, instead of a missing button.

## Simpler model settings

**The founder asked for a better way to add models.**

- A connection has a name, an endpoint and an API key. Models are added to it afterwards, as a step of their own.
- The models come from the endpoint’s own list. Nobody types a context window.
- Models have icons.
- The note about what an endpoint receives is gone from the form. An endpoint still receives every question and the pages Ask reads for the person asking, including restricted ones.

These choices were made while building and need the founder’s review.

- Adding a connection opens the list of its models right away.
- The list leaves out models that cannot use tools. A name that is not listed can be typed.
- Each model is still tested before it is added. OpenRouter shows its list without a key, so a wrong key there shows up in that test.
- A connection holds up to 20 models.
- Icons come from the open-source package `@lobehub/icons-static-svg` and are told from the name of the model.

## Subpages and their order

**The founder asked for pages that nest like in Notion.**

- `/page` adds a page below the open one and links to it in the text.
- Pages are ordered and nested by dragging them in the sidebar.
- A page no longer lists the pages below it by itself. It links to them where its writers put the links.
- A page ends with its parent page and its related pages, which are all pages its text links to. It does not show its siblings. Agents see the same.
- Teammates is only in Settings and no longer in the rail.

These choices were made while building and need the founder’s review.

- `+` beside `Pages` adds a page at the top level, open to everyone. `+` on a row adds one below that page, with the same readers.
- Pages are no longer below Home unless someone puts them there. Home stays first.
- Everyone sees the same order. Anyone who can read a page can move it.
- Moving a page does not change who can read it.
- Taking the link out of the text does not remove the page, and moving a page does not change the text.
- `Move to…` in the menu of a page does the same as dragging, for a keyboard or a phone.
