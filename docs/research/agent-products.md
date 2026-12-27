# What other agent products teach us

26 December 2026 · Read from source code, changelogs and design notes at that day’s commit. Nothing was run. It shapes the [agents plan](../architecture/agents.md). Products marked “patterns only” have a license that does not fit ours, so no code comes from them.

| Product                                                                                                                                                | License             | Commit                          | Closest to Runhall in                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- | ------------------------------- | ------------------------------------------- |
| [QM](https://github.com/yc-software/qm)                                                                                                                | MIT                 | `8e485fc`                       | Own loop and durable runs on PostgreSQL     |
| [Rowboat](https://github.com/rowboatlabs/rowboat)                                                                                                      | Apache-2.0          | `26b3103`                       | Agents and people in one chat               |
| [T3 Code](https://github.com/pingdotgg/t3code)                                                                                                         | MIT                 | `6a1b378f`                      | Approval and question cards, model picker   |
| [Hermes Agent](https://github.com/NousResearch/hermes-agent)                                                                                           | MIT                 | `584faaea`                      | Notes, questions, lost replies              |
| [OpenClaw](https://github.com/openclaw/openclaw)                                                                                                       | MIT                 | `58f17db77`                     | Notes per person, group chats               |
| [Onyx](https://github.com/onyx-dot-app/onyx)                                                                                                           | Patterns only       | `b384c53`                       | Saved approvals, saved reasoning            |
| [Paperclip](https://github.com/paperclipai/paperclip)                                                                                                  | MIT                 | `02addd85`                      | Versions and uncertain calls                |
| [TeamBot](https://github.com/NastyRunner13/teambot)                                                                                                    | Apache-2.0          | `b4f377b`                       | One Docker computer for each agent          |
| [Kortix](https://github.com/kortix-ai/CompanyOS)                                                                                                       | Patterns only       | `87a43f40`                      | A long, dated list of mistakes              |
| [Rerun](https://github.com/rerun-build/rerun), [agentes-chat](https://github.com/agentes-chat/agentes-chat), [Flux](https://github.com/ColdPhase/flux) | Patterns only, AGPL | `56831c3`, `74a068a`, `9c1b57c` | Desktop and takeover, ordering of approvals |
| [Trinity](https://github.com/Abilityai/trinity), [OneCLI](https://github.com/onecli/onecli), [Open Ankole](https://github.com/AgentBull/open-ankole)   | Apache-2.0          | `43b813a`, `dfe3aa8`, `0c9f6bc` | Notes, key gateway, company brain           |
| [Agent Swarm](https://github.com/desplega-ai/agent-swarm)                                                                                              | MIT                 | `9f1f2dd`                       | Questions as follow-up work                 |

## Agents working together

- **Waking beats polling.** Trinity measured [$246 of polling and 13 repeated hand-offs](https://github.com/Abilityai/trinity/blob/main/src/backend/services/caller_wake_service.py) for work that was already done. T3 Code tells the model that completion wakes its thread and that it should not wait.
- **Every hand-off needs a record.** In agentes-chat a note between agents left none, and the person [heard twice that nothing had happened](https://github.com/agentes-chat/agentes-chat/blob/main/docs/adr/0095-handoffs-come-back.md) while the work was under way. Now all results of one turn come back together, once, and a task that waits for a person does not hold up the others.
- **Answer where the person asked.** agentes-chat moved hand-offs into threads of their own, and people no longer knew where the agent was answering.
- **Count hand-offs on the server.** Trinity allows 8 in a row, Rowboat 20. QM leaves the message unread after 8. Rowboat first had 3, which one review with a correction used up.
- T3 Code keeps three things apart: a task that reports back, a new thread that a person asked for, and a message to an existing thread.
- In [Grok Bot](https://docs.x.ai/grok-bot/chat-and-collaboration) agents message each other without a switch to stop it, and the hand-off shows in the conversation. A Team Bot in Slack can reach the asking person’s own bots.

## Agents as members, threads as work

- **One table for people and agents.** Rowboat and Open Ankole have it. Paperclip has separate columns and later had to work out missing authors.
- **T3 Code** saves when a thread was settled or snoozed and works out its state on reading. A message from a person ends a snooze, results of agents do not. Threads settle after 7 quiet days. See its [sidebar](https://github.com/pingdotgg/t3code/blob/main/docs/user/thread-sidebar.md).
- **Agent progress must not reopen finished work.** Agent Swarm had to change that.
- **OpenClaw** separates who created a thread from [who owns it](https://github.com/openclaw/openclaw/blob/main/docs/concepts/multi-user.md). Owning changes no access.
- **The inbox is a query** in Rowboat and Trinity. agentes-chat showed “waiting on you” to everyone who could decide, and now only to those asked.

## Skills

- **The format** is a [folder](https://agentskills.io/specification) with instructions, scripts, references and templates. The model sees names and descriptions first and loads the rest when needed. [Plugins](https://agent-plugins.org/specification) bundle skills with MCP servers, and [MCP servers can offer skills](https://modelcontextprotocol.io/extensions/skills/overview) themselves.
- **Agents write most new ones.** In [Grok Bot](https://docs.x.ai/grok-bot/skills-routines-and-automations) you ask the bot to save what it just did, or show it a browser task for up to 10 minutes. TeamBot [records the same way](https://github.com/NastyRunner13/teambot/blob/main/docs/guides/skills-and-memory.md) and leaves out passwords.
- **Save directly, with Undo.** OpenClaw retired approval first. agentes-chat did the same. Grok’s Team Bots keep a review by the owner or a manager. OpenClaw’s review of finished work says that most reviews change nothing and allows one change.
- **Public directories were attacked.** In December [JFrog found about 10,000 malicious skills](https://research.jfrog.com/post/leaderboardcoup-skills-sh-campaign-windows-infostealer) that reached the top of skills.sh. Hermes now refuses skills.sh and ClawHub. Paperclip [fixes a GitHub skill to one commit](https://github.com/paperclipai/paperclip/blob/master/docs/guides/agent-developer/skills-store.md) and keeps the original read-only.
- **Load on demand.** Copying all skills to the computer in every turn once blocked QM for 5 minutes.

## Asking a person

**A request must not hold the conversation.** In Kortix one unanswered question [blocked a conversation for five days](https://github.com/kortix-ai/CompanyOS/blob/main/.agents/skills/learnings/entries/2026-10-14T192741Z-never-let-an-unanswered-question-block-a-session-a-new-messa.md). Dismissing it lost the question, so requests are now put aside and the decision arrives as a new message. Rowboat’s [app changes](https://github.com/rowboatlabs/rowboat/blob/main/apps/harbor/SPEC.md), Open Ankole, Agent Swarm and Rerun also end the turn and start another. Onyx saves the wait instead. That works too, but refuses new messages meanwhile.

**An approval runs the saved call, not a new one from the model.** QM, Rowboat, OneCLI and Kortix do this. In Trinity the card was once built separately from the call, and it hid a part that then ran.

**Text does not decide an approval.** Rowboat calls reading a decision out of text guessing. In a shared thread, one person’s remark could cancel another’s email.

**People complain more about being asked than about not being asked.** [Feedback Bench](https://feedbackbench.com/articles/users-fault-personal-agents-more-for-holding-back-than-for-overstepping.md) counted 143 people whose agent asks too much and 58 whose agent acted without consent. 60 of the 143 had already said yes. Remembering by exact arguments causes this. OpenClaw, T3 Code and agentes-chat remember the agent, server and tool. Rowboat first asked for every browser click and then made full access the default.

## Memory

- Hermes and OpenClaw change a passage of the note. Hermes removed replacing whole entries. Trinity lost a person’s change when two writers used an old copy, and now compares first.
- Save what a person says about how to work. Never save from pages or tool results, as in Onyx. Hermes found that a note such as “the browser does not work” makes an agent refuse for months.
- Automatic collecting needs constant cleaning. Agent Swarm added expiry and removal of duplicates. OpenClaw retired its background consolidation. Rerun’s index grew to 189,000 characters.

## Models

- **Saved reasoning is fragile.** Onyx documents that Claude models from Opus, Sonnet and Haiku 5.5 refuse it when anything before it changed. It sends reasoning back only within the current run. Rerun does the same, but found endpoints that demand it for older turns.
- T3 Code’s picker has endpoints at the side and one search across all of them.

## Connections

- **A lost reply is not a failure.** Hermes, QM, Paperclip, Kortix and TeamBot tell the model that the result is unknown and never send again.
- **Two refreshes at once can end a sign-in**, because some refresh tokens work once. OneCLI, Hermes and Agent Swarm lock them.
- Hermes ties a sign-in to the address of its server. agentes-chat gives each connection its own tool names, after a second account replaced the first.
- The description of every tool goes to the model with each step. 105 tools cost agentes-chat about 48,000 tokens each time. Hermes and Rerun give the model a search tool instead once there are many.

## Computers

- **Hosting it yourself works with plain Docker.** TeamBot runs one container for each agent with a desktop, a browser and a kept home folder. Rerun runs one for all. Both share the kernel with the server, and TeamBot’s server controls Docker.
- **Hermes** runs TigerVNC and Xfce [inside the same container as the commands](https://github.com/NousResearch/hermes-agent/blob/main/bots/desktop/sandbox_host.py). It found that 256 processes and Docker’s 64 MB of shared memory are too little for a browser. It allows 2,048 and 1 GB. It loses browser sign-ins when the image changes, because they are outside the kept folder.
- **Elements before pixels.** agentes-chat measured its pointing model on 39 small targets. It hit 22 at the first try and 35 with a close-up. TeamBot and agentes-chat read web pages as elements and keep the mouse for other apps.
- **Typing loses characters.** Accents and capitals arrived wrong in agentes-chat and Rerun. Pasting worked.
- A desktop with Chromium and two tabs takes about 780 MB in agentes-chat.
- **Providers change.** Kortix removed both E2B and Daytona. agentes-chat removed its cloud computers and uses a server the team owns. OneCLI removed its hosted agents.
- **Sleep loses more than expected.** Kortix found background programs gone after waking, or runaway ones back. A status check can wake a computer.
- **Stop must reach the computer.** TeamBot first cancelled only its own request, and the command kept running.
- E2B ends a computer at a deadline that has to be moved before each command, as QM and Paperclip do.
- QM’s lock on the whole computer made threads wait for each other. Rerun locks only the screen.

## Versions

Nobody we read pins skills by default, and none lets each teammate choose when to update an agent. Kortix and Onyx use the current version. Paperclip built revisions of instructions and later dropped them. We found no reason given.

## Not checked

Whether any of this behaves as its code says, the closed products beyond their documentation, and Dust, whose repository is no longer public. Feedback Bench had AI agents sort public posts, so its numbers show a direction only.
