# Create agents and bots in plain language

```mermaid
flowchart LR
  A[Describe job] --> B[Generate editable draft]
  B --> C[Choose tools, context and triggers]
  C --> D[Activate version]
  D --> E[Company main thread]
  E --> F[Inspect or steer]
  F --> G{Thread mode}
  G -->|Shared| H[Workspace API and company connections]
  G -->|Only me| I[Private session]
  H --> J[Thread owners]
  I --> L[Creator only]
  J -->|Agent needs input| K[Each owner’s inbox]
  I -->|After stop and explicit review| M[Create shared copy of permitted content]
  M --> H
```

## AGENT-1 Describe a job

Draft · First · [Source](../meetings/2026-12-26/decisions.md#agent)

As a nontechnical teammate, I want to create an agent in my own words so I can automate a recurring responsibility.

1. I create an agent with a name, a face, instructions and a default model. Drafts written from a description are [left out for now](../meetings/2026-12-26/decisions.md#agent). What it does again and again by itself is a [routine](automation.md#run-2-run-on-a-cadence).
2. Only I can use a new private agent until I share it. The owner and admins can see and change it. It reads only the pages that the person using it can read.
3. Closing the form or leaving the screen asks before it drops what I wrote. If the answer gets lost, creating again does not make a second agent.

## AGENT-2 Edit and activate

Draft · First · [Source](../meetings/2026-12-26/decisions.md#agent)

As the maker of an agent or an admin, I want to inspect and revise its definition so I control what I delegate.

1. Change name, face, instructions and default model without editing code. Skills and tools follow with their own parts.
2. A missing field shows what to enter. If someone else saved in the meantime, my text stays and I choose which one counts.
3. New instructions or another model save a version. Each run records the version it uses and keeps it to the end. An old version can be restored.
4. If the default model is removed, the agent says so and the person picks another one. Nothing replaces it silently.
5. An agent has a short note about how I like to work. I can read, change and clear it, and nobody else can open it, not even the owner. It is in what the agent gets when I begin something, never when a teammate does. The agent changes it when I ask it to remember something or correct it. Teammates see that it did, not what it says. Once I clear the note, its words are in no thread either.
6. Text that I have not saved stays on screen to copy when I can no longer change the agent or lose the workspace.
7. Each tool is On, Ask or Off. With Ask, the agent shows a card with exactly what it wants to do and waits until someone in the thread allows it once, for the thread or always, or declines with a reason. A changed tool applies at once and saves no version. **Ask again** takes back what that card allowed. A tool that only reads is On or Off. If an allowed call would do something else than the card showed, nothing happens and the agent may ask anew.

## AGENT-3 Create a bot identity

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#agent)

As a team lead, I want to expose an agent as a named bot so people can reach it from their tools.

1. Choose an existing agent, display name and channel binding.
2. A mention resumes the matching shared thread and a repeated event does not create another reply.
3. Disconnecting a channel stops that binding without deleting the agent or its history.

## AGENT-4 Share a session

Draft · First · [Source](../meetings/2026-12-26/decisions.md#agent)

As a colleague, I want to join an agent’s work so two people can steer a single result.

1. I can share a [private agent](../meetings/2026-12-26/decisions.md#agent) with teammates. Each uses it with their own access, in threads only they see, sees what a newer version changes, and moves to it when they want. When I stop sharing, its work for them ends and it disappears for them.
2. In a shared thread of a public agent, everyone who holds the agent’s roles follows the same ordered steps and messages and can write in it without an invitation. Each message shows its author’s name, and the model is told who wrote what.
3. Messages written at the same time join one run in one order for everyone, and reconnecting from a cursor fills gaps once. Choosing a teammate after `@` addresses a note to that person by ID, even when two people share a name. Typing a name alone sends an ordinary message. A note can open a thread, starts no work, needs no budget and shows whom it is for. The agent reads it in its next step. If the person cannot open the thread, sending fails with a sentence that names them.
4. An interrupted run exposes its last completed step and any uncertain external effects.
5. A shared thread always uses workspace inference and company connections. Reject personal subscriptions and personal tool identities even for its first message or a single remaining participant.

## AGENT-5 Maintain a roster

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#agent)

As an operator, I want an overview of humans, agents and bots so I can change who owns what.

1. See each agent’s owner, active version, jobs, available tools and recent cost. Show the effective account for my own runs.
2. Pausing an agent prevents new dispatches and reports what happens to current work.
3. Reassigning ownership keeps history and flags connections requiring reauthorization.

## AGENT-6 Talk to a company agent

Draft · First · [Source](../meetings/2026-12-25/decisions.md#agent)

As a teammate, I want to open an agent’s conversation and steer its work in context.

1. The same chat layout is used across personal and company workspaces. The list of agents stays beside every screen of Agents. The threads stand on the right, of the open agent or of all. Each shows its agent, what goes on, its owners or **Only me**, and the icon of its model. A thread opened between all of them leads on to its agent.
2. The composer shows the model alongside the device. I can override the default for my next message without changing anyone else’s settings. A follow-up retains the working context and identifies evidence or the related draft, decision or task.
3. Teammates can follow an active run directly in the main thread and continue it without opening a separate panel.

## AGENT-7 Configure an existing agent from chat

Draft · First · [Source](../meetings/2026-12-25/decisions.md#agent)

As an agent owner, I want the three-dot menu in chat to open that agent’s current configuration.

1. The menu opens from both the original conversation and its follow-up. It offers configuration, current work and the full roster. Opening and closing it preserves the sidebar, selected thread, audience and environment.
2. The configuration identifies the agent and version, instructions, model, trigger, context, and each tool with On, Ask or Off. For each shared connector show the [workspace default or dedicated agent account](integrations.md#link-10-choose-a-connection-for-each-agent-tool) and any missing authorization.
3. Cancel preserves the published definition. Saving an edit produces a new version for subsequent runs and lets me return to the same agent.

## AGENT-8 Start a company or private thread

Draft · First · [Source](../meetings/2026-12-25/decisions.md#agent)

As a teammate, I want to explore one topic with an agent in a separate thread without interrupting its main conversation.

1. A public agent has no single main thread. It opens on a new message with its threads beside it. Everyone who holds its roles can follow active work, earlier steps and the names of who wrote, and reply without an invitation.
2. A new thread of a public agent shows **Shared** or **Only me** before the first message, and the choice is fixed from then on. Shared is the default. Threads of a private agent are always Only me. Selecting a personal plan requires Only me. A shared draft cannot start on that plan. Never expose a private source through a link.
3. An Only me thread is visible only to its creator and the responding agent, which has the same access as in a shared thread. Its title, existence, messages, tool results and derived facts stay out of teammates’ views, also those of the owner, out of company search and out of later shared runs. The creator can reopen it from the thread list, where a lock marks it. It is deleted when its creator leaves the workspace.

## AGENT-9 Organize shared threads

Draft · First · [Source](../meetings/2026-12-25/decisions.md#agent)

As a teammate, I want to snooze, wake, settle and reopen a shared conversation for all its participants so we see the same work queue.

1. Working and Paused describe activity. Active, Snoozed and Settled describe how the team has organized the conversation. The list shows them in this order, with one agent and with all of them. Active threads always show, and the other two groups open with a click. Show who changed it and when it will wake.
2. Snoozing changes the shared thread for every participant, including members reconnecting later. It does not stop active work. Anyone in the conversation can rename, snooze, wake, settle and reopen it for everyone, or ask the agent to. An agent reads times in the time zone of the person it works for. Only the owner can see or change a private thread.
3. A wake deadline, new human message, new question for a person or paused run, also in a task below, brings the conversation back for everyone. Progress and results of an agent do not wake it. A settled conversation stays searchable and reopens on reply. A conversation settles by itself after seven quiet days, not counting the time that tasks still work, and a snooze that ends begins them again.
4. The web app and MCP gateway use the same thread state. An old timer cannot undo a later snooze. Repeated requests apply once. When two people change it at the same moment, one change counts and the other person hears that the thread has moved on.
5. Settle is available only in the list of threads. Use the checkmark on the intended row, or the menu of a snoozed one. It is refused while an agent works in it or in a task of it or a request is open, and says which. Undo puts the thread back where it was, also into an earlier snooze. Reopening restores the same conversation, audience and environment.

## AGENT-10 Transfer responsibility for a thread

Draft · First · [Source](../meetings/2026-12-25/decisions.md#agent)

As a teammate, I want to transfer an eligible conversation to someone else so requests reach the person responsible for the work.

1. Start with the human creator or, for a recurring automation, its designated owner. Show thread owners separately from the agent maintainer, issue assignee and device owner. One owner always remains. When the last one leaves or loses access, whoever made the agent owns the thread, and otherwise the owner of the workspace.
2. Anyone in a shared thread can assign it to a teammate with thread and agent access while a workspace-funded server or cloud run continues. An owner who does so gives up their own place. Preserve other co-owners. Recheck eligibility when saving. Private threads stay private.
3. Move every unanswered request, including deferred requests, to the resulting owners and route future requests there. Preserve request IDs, revisions and wake times. Remove the former owner’s pending entries. Keep resolved history and record who changed ownership and when.
4. Ownership changes are available only on shared threads. A private session stays with its creator. Once stopped, its owner can [share a reviewed copy](providers.md#model-11-share-a-finished-private-conversation) without transferring the original provider session.
5. Reassignment preserves the company sender, worker and payer. A rejected change leaves owners and requests intact. See [provider terms](../research/providers.md#thread-ownership-and-personal-subscriptions).

## AGENT-11 Limit access to an agent

Draft · First · [Source](../meetings/2026-12-25/decisions.md#agent)

As an agent owner, I want to choose who can use an agent and which pages it can read so I can delegate sensitive work within a workspace.

1. A new agent is public and without roles, so the whole workspace can use it. Giving it roles to read with restricts it to the people who hold all of them. Admins and the roles chosen as its editors change it, not whoever made it, and the form says so before saving.
2. Someone without its roles cannot discover the agent or its threads in the roster, search, mentions, inbox, tool discovery or direct links, and gets the same answer as for an agent that does not exist. Losing a role ends their open streams.
3. The agent reads pages with its own roles, never with those of the person asking, so everyone who can use it gets the same answer and gains no new page permissions. A role can be unrestricted and read every page. A run goes on as the agent when the person who started it loses the role or leaves, and the next search no longer finds a page whose role the agent lost.
4. Changing roles cannot make an Only me thread shared. The form says in plain words what the agent will read and who can use it before saving, and opening it to everyone asks first. A role cannot be deleted while an agent has it.

## AGENT-12 Join a shared thread as a co-owner

Draft · First · [Source](../meetings/2026-12-25/decisions.md#agent)

As a teammate, I want to assign myself alongside an existing owner so I can cover their work when they are away.

1. From an eligible shared thread, choose Assign to me. Keep the existing owners, show the updated list to participants and record the change. Repeating the action adds no duplicate. Reading, mentioning or replying alone never assigns me.
2. Show all unanswered requests and future requests to each owner. Two owners can see the same card, and the [first valid answer](inbox.md#dec-4-resolve-once-across-teammates) clears it for both.
3. Check current membership, thread audience and agent access. Losing access removes pending entries and prevents stale submissions. No one can join another person’s private thread.
4. Personal subscription sessions never have co-owners. Self-assignment is available on an eligible shared copy. It gives no access to the original private thread.

## AGENT-13 Give an agent a computer

Draft · First · [Source](../meetings/2026-12-26/decisions.md#agent)

As a member, I want an agent to have a computer of its own so it can keep files and programs between threads.

1. A public agent has one computer for everyone who uses it. A private agent has one for each person using it, and nobody else can see or wake that one. Its settings say which it is, and an Only me thread of a public agent says that its computer is shared.
2. The settings show whether it is asleep, waking up or awake. I can wake it. It falls asleep after half an hour without use, or sooner when another computer needs its place. It keeps its files, also when its image is updated. While it is awake, the settings say how much space its files take.
3. When its files are gone, the settings say so and it stays off. Only a person starts it with an empty home folder, after a question.
4. When it cannot wake up, I read why: too many are awake, Docker does not answer or takes too long, or the image is missing. On a server without Docker everything else works.
5. When I leave, when a private agent is no longer shared with me or when the agent is deleted, the computer and its files are removed for good.

## AGENT-14 Send files to an agent

Draft · First · [Source](../meetings/2026-12-26/decisions.md#agent)

As a member, I want to send files with a message so an agent can work with them on its computer.

1. I choose, paste or drop up to 10 files of 25 MB each, and can send them without words. Where a file cannot be added, I read why. I see each upload and can remove a file or try it again. A message that is not sent keeps its text and its files. While the first message of a thread is on its way, I cannot change it.
2. Everyone who sees the thread can download its files, and nobody else. A second file with the same name gets a number.
3. A file is always downloaded and never opened as a page of Runhall.
4. The agent finds the files in the folder of the thread before its first command and knows where they are.
5. An agent can attach files from its computer. They stand below its answer, and everyone who sees the thread can download them.
6. An agent can hand over files from its computer with a task and with a later message to it. I see them in the thread of the task, and the other agent finds them on its own computer. Files that it attaches come back with the result, to me and to the agent that asked.

## AGENT-15 See and stop what an agent runs on its computer

Draft · First · [Source](../meetings/2026-12-26/decisions.md#agent)

As a member, I want to see the commands of an agent and stop them so I know what it does and nothing goes on unseen.

1. While a command runs, the thread names it, and it opens to show the whole command and the end of its output. Afterwards it says how the command ended: well, with an exit code, stopped, not run or unknown. When the computer was off, I read why.
2. A command that takes long goes on while the agent answers. The agent can look at it again or end it. As long as it runs, the thread shows it with a Stop of its own, and afterwards how it ended.
3. Stop ends every command of the thread and of the tasks below it, also of finished ones, and leaves those of other threads alone.
4. A command runs once, also when a worker of Runhall is lost in the middle. When nobody can say what it did, the thread says so and it is not run again.
5. The settings of an agent have Run commands and Attach files on On, Ask or Off, and both start on On. With Ask, the card shows the command exactly as it will run.

## AGENT-16 Use websites and take over the screen

Draft · First · [Source](../meetings/2026-12-26/decisions.md#agent)

As a member, I want to watch an agent use a website and sign in myself so I can keep a password out of the chat.

1. The agent can open and read a website, fill in a form and use a button. Each thread has its own tab and downloads. A model that can read pictures can also look at the page and use the desktop. The model settings say which it can do.
2. Each of these tools starts on On. I can set it to Ask or Off. When asked, I can see what the action will do. If an action might already have happened, the agent is told to check.
3. I see a small live picture while the agent works. I can open the screen beside the thread, where I drag its edge to the width I want, or in full screen. On a phone it always fills the screen. It takes the place of the list of threads until I close it. When something else in the thread waits for me meanwhile, full screen says so. Losing access to the thread ends the picture.
4. Anyone who can write in the thread can take over. That opens full screen, and handing back closes it again. I can leave and enter it without losing control. When two people try, one gets control and the other sees who has it. A public agent warns me that everyone who uses it can use accounts I sign in to.
5. The agent can ask me to take over with a card that explains why and opens the computer. During takeover only I see the screen. My clicks and typing stay out of the thread, the model’s input and the recording.
6. I hand back the computer or it goes back after five minutes without a click or a keypress, even if I close my laptop. The agent that asked goes on. Sign-ins survive sleep.

## AGENT-17 Teach a task by showing it

Draft · First · [Source](../meetings/2026-12-26/decisions.md#agent)

As a member, I want to show an agent a task once in its browser so I get a draft skill without writing it from nothing.

1. In the computer panel I choose **Teach a task** and do the task. I see how long it has recorded and how many actions. **Done** makes the draft. **Cancel** keeps nothing.
2. A recording ends after 10 minutes or 1,000 actions. It also ends when I hand back the computer or leave it alone for five minutes. If I do not choose **Done** within the next five minutes, it is gone.
3. The recording says what I did in the words on the page, such as the name of a button or field. It has no pictures.
4. Before I record, Runhall says what **Done** sends to the model: the pages I open, what I click and type, and text from the last page. What I type into fields that it recognises as passwords, sign-in codes or cards is never recorded, sent to the model or stored. If a page repeats it, the recording leaves it out there too. It says that it can miss a field. The draft says where a person has to take over.
5. The draft says what the task needs, its steps and how to tell that it worked. Runhall may ask me one question first, and I can skip it.
6. I see the draft beside what I did and can change it. Only I can see both. **Save** makes it a skill, for the team or only for me. After **Save** or **Discard** the recording is deleted. After a day nobody can open it, and it is deleted within an hour.
