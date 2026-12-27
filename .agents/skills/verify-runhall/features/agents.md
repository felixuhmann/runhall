# Agents

A member makes an agent for one kind of work, gives it a name, a face, instructions and a default model, and talks to it. A public agent, the default, reads with its own roles, and everyone who holds them uses it together. A private agent reads only what the person using it can read, and its maker shares it with teammates.

## Sub-features

- `create` makes an agent, public unless `Private` is chosen. Closing the dialog asks first once something was written.
- `roles` chooses the roles a public agent reads with and the roles that can edit it. The form says what it will read, who can use it and whether you can still change it.
- `shared` is a thread of a public agent that everyone with its roles reads and writes in, with a name on each message. `@` and a teammate’s name at the start writes to them without an answer.
- `mention` chooses an agent to hand work to or a person to leave a note for.
- `tasks` shows each agent, task, current work and elapsed time. A row opens a thread beside the caller. `Stop` on a row stops that branch. Stop in the composer ends all open work. A paused row names the agent that is paused, also several levels below, and `Continue` on it goes on there. Anyone who can write to the caller can stop or continue the work. Choosing a replacement model requires access to the paused thread.
- `results` shows `Results came back` with the tasks that returned and `Paused` beside waiting siblings, where the agent speaks again.
- `only-me` is a thread of a public agent that nobody else sees, chosen before the first message.
- `copy` makes a public agent from a private one.
- `face` is one emoji, from a searchable list or typed.
- `talk` starts a thread with it. Threads of an agent stay beside it and never appear in `Ask`. Everything in [Ask](ask.md) about steps, `Stop`, `Continue` and models works here too.
- `edit` saves a new version for new instructions or another model. A new name or face applies to everyone at once.
- `conflict` keeps both texts when two people edit at the same time.
- `share` gives a private agent to teammates. `stop-sharing` ends its work for one of them and hides the agent and their threads until it is shared again.
- `update` lets a teammate look at what a newer version changes, and take it when they want.
- `restore` adds an old version again as the newest.
- `no-model` says when the default model was removed and asks for one. Nothing replaces it silently.
- `admin` lets the owner and admins change or delete agents that they cannot use.
- `note` is what an agent knows about the person who opens it. Only they read, change and clear it.
- `remember` changes that note from a thread. Others see that it changed, not what it says.
- `delete` removes the agent and every thread with it, for everyone.

## How to get to it (user POV)

- Choose `Agents` in the sidebar, between `Company brain` and `Ask`. The overview lists every agent once with `Public` or `Private` beside it, and `New version` marks those with a newer one. `New agent` is at the top right.
- Choosing one opens a new message with its threads in the panel. For a public agent the panel says `Threads`, puts a lock on those that are Only me and names who started the others. At the message box, `Shared` or `Only me` says who sees the thread and can be changed until the first message is sent. The panel also leads to the other agents, with a dot on those with a newer version. `All agents` leads back.
- `Settings` at the top right is there for its maker, the owner and admins. A private agent has `General`, `Sharing` and `Versions`, and `Copy as public agent` in `General`. A public one has `General`, `Roles` and `Versions`, for admins and the roles that edit it. `Delete agent` is at the end of `General`.
- `What it knows about you` stands under the name of an agent on a new message, and in its `…` menu at the top right.
- Agents that someone can change but not use stand under `Agents you can only change` and open on their settings.

## Driving it with verify-app

Preconditions:

- Mira owns the workspace at `$BRAIN`, Ana is a member and `$MODELS` holds the address of the scripted models. `ask` and `use_model` from [Ask](ask.md) run in the same shell. Start with `use_model obeys`. This model answers with the words that its instructions put in “…” after `Say`, so each answer shows which version ran.

```sh
tell() { # person, message, on the screen of an agent
  app as "$1" fill "getByLabel('Message')" "$2"
  app as "$1" click "getByRole('button', { name: 'Send' })"
}
tab() { app as "$1" click "getByRole('tab', { name: '$2' })"; }
```

- **Tasks.** Run `use_model teammate`. Create two public agents named Research and Finance. In Research, type `@fin`, choose Finance with Enter, add “Prepare the May report” and send. Expect “Working on 2 tasks”. Open “Check the figures”, write “Include Europe.” in the dialog and close with Escape. Stop “Write the outline” before 12 seconds pass. Open the first task again and check the message. Once the results arrive, reload and check both rows, the stopped label and one combined answer. Try the same at phone width, in dark mode and as a teammate. In another thread use Stop beside Send and check that both tasks stop.
- **Paused below.** The model `teammate` makes the calls that a message lists after `Calls:`, and a task whose text is `Pause here` pauses. Create Middle and Legal and keep their IDs. Tell Research `Calls: [{"name":"delegate","input":{"tasks":[{"title":"Ask Legal","agentId":"<Middle>","task":"Calls: [{\"name\":\"delegate\",\"input\":{\"tasks\":[{\"title\":\"Pause here\",\"task\":\"Pause here\",\"agentId\":\"<Legal>\"}]}}]"}]}}]`. `app see mira "Legal is paused"` finds the row of Middle. Give Middle a role that Ana lacks. After `app as ana goto` the thread, her row says `You cannot open it` and does not open. Run `app as ana click "getByRole('button', { name: 'Continue Ask Legal' })"`. `app see mira "Results came back"` finds the block and the answer after it.
- **A missing model.** Repeat with Legal created without a model and a second task for Research. Check `Paused` beside Middle in `Results came back`. Ana sees whom to ask to pick a model. Mira presses `Continue Ask Legal`, sees Legal with `Task from Middle`, picks `teammate` and continues. Reload and check that the row says `Done`.
- **Budget.** With a task paused, set the workspace budget below current use. Check that Continue shows the same refusal in the task and on its row. Clear the budget and try again.
- **Many rows.** Hand twenty tasks with titles of 180 characters to an agent with a name of 40. `Worked on 20 tasks` stands above twenty rows, and nothing is wider than a phone.
- **Deleted agent.** Hand a task with `Wait 60000` to an agent and delete that agent. Its row says `Agent deleted`, opens nothing, and `Results came back` lists it as stopped.
- **Proof.** Run `app proof` for the list after `@`, the rows while they work, a task beside the chat, the results, a paused row and the twenty rows, each on a desktop and after `app as mira resize 390 820`, in light and after `app as mira eval "document.documentElement.classList.add('dark')"`, because nothing in the app switches to dark yet.
- **Choosing a name.** In Shared, choose a teammate with `@` and send a note. Expect “starts no work”. In Only me, the picker offers only agents. A teammate cannot open the task URL. Give Finance a role that Research lacks and check that the choice disappears.
- **Create.** Run `app as mira goto "$BRAIN/agents"`, `app see mira "New agent"` and `app as mira click "getByRole('button', { name: 'New agent' })"`. Run `app as mira click "getByRole('radio', { name: /^Private/ })"`, because the steps down to `Delete` are about a private agent. Fill `Name` with `Finance` and `Instructions` with `Prepare payroll. Say “Version one.”`. Run `app as mira press Escape`. `app see mira "Leave without saving?"` finds the question. Choose `Keep editing`, then `Create agent`. `app see mira "You made it"` finds the agent. Keep its path with `AGENT=$(address_of mira)`.
- **Face.** In the dialog, run `app as mira click "getByRole('combobox', { name: /^Face/ })"`, `app as mira type "payroll"` and `app as mira press Enter`. The button shows an abacus. Typing `🦩` instead takes that one.
- **Talk.** Run `tell mira "Hello"`. `app see mira "Version one."` finds the answer and the panel lists the thread. After `app as mira goto "$BRAIN/brain/ask"`, the list there does not have it.
- **Share.** Run `app as mira goto "$AGENT/settings/sharing"`, `app as mira click "getByRole('button', { name: 'Share', exact: true })"`, `app as mira click "getByRole('option', { name: /Ana Rivera/ })"` and `app as mira click "getByRole('dialog').getByRole('button', { name: 'Share' })"`. After `app as ana goto "$AGENT"` and `tell ana "Hello from Ana"`, `app see ana "Version one."` finds her answer. She sees none of Mira’s threads and no `Settings` at the top.
- **Update.** Run `app as mira goto "$AGENT/settings"`, change `Version one.` to `Version two.` and choose `Save changes`. `app see mira "when they choose Update"` finds the notice. After `app as ana reload`, `app see ana "Mira Klein changed this agent"` finds the notice. Tell it something: it still says `Version one.` `What changed` shows both versions side by side. Choose `Update` there or in the notice. `app see ana "New messages use version 2"` finds the result. Tell it something again: `Version two.`
- **Restore.** Run `tab mira Versions` and `app as mira click "getByRole('button', { name: 'Restore version 1' })"`. `app see mira "Version 1 is back as version 3"` finds the notice, and version 3 says `Same as version 1`.
- **Conflict.** Open `$AGENT/settings` in two tabs of Mira. Save in one. Change something in the other and save. `app see mira "Someone else changed this agent"` finds the alert above the form and the text is still there. `Discard my changes` shows the newer one and `Save over it` keeps the text on screen.
- **No longer allowed.** Write something in `General` of a public agent as Ana, who can edit it through a role. Take her out of the role as Mira and save as Ana. `app see ana "You can no longer change this agent"` finds the notice, and her words stay to copy. Leaving asks first.
- **No model.** Remove `obeys` as Mira in Models, with another model left. After `app as ana goto "$AGENT"`, `app see ana "has no model of its own"` finds the notice. Sending keeps the text until a model is picked.
- **Stop sharing.** Pick `slow-researcher` as Ana, run `tell ana "Work for a while"` and `app see ana "Thought 2."`. As Mira choose `Stop sharing` beside Ana and `confirm mira "Stop sharing"`. `app see ana "This item is unavailable"` finds that it is gone while it worked. Share it again. Ana’s thread is back and says `Stopped`.
- **Admin.** Make a third person an admin. Their `Agents` lists Finance under `Agents you can only change`. `$AGENT` leads them to its settings, without `Open chat`.
- **Delete.** Run `tab mira General`, choose `Delete agent` and `confirm mira "Delete agent"`. `app see mira "Finance was deleted"` finds the notice. After `app as ana goto "$AGENT"`, `app see ana "This item is unavailable"`.
- **Public, with a role.** Make a role `Finance` with Ana in it and a page `Payroll` that only Finance reads, as [Roles](roles.md) says, and `use_model researcher`. In `New agent` leave `Public`, fill `Name` with `Payroll desk` and run `app as mira click "getByRole('switch', { name: 'Reads with Finance' })"`. Each role has a row with a switch for `Reads with` and one for `Can edit`. `app see mira "People in Finance can use it and read its shared threads."` finds the description. Choose `Create agent` and keep its path in `DESK`.
- **Shared.** Run `tell mira "Bonuses?"`. The answer quotes the page. As Ana, open the thread from `Threads`. `app see ana "Mira Klein"` finds the author. Run `tell ana "Bonuses again?"`. Mira’s window shows `Ana Rivera` and the answer without a reload. Run `tell ana "@Mira thank you"`. `app see mira "Ana Rivera to Mira Klein · starts no work"` finds the note, and no answer follows it. A first name that two teammates have names both. `@` and the name of a member who cannot use the agent sends nothing, and the line under the composer says `<name> cannot open this thread, so this was not sent.` After `Continue`, the one who chose it reads `You continued.` and everyone else reads their name. A new thread that begins with `@Ana` opens with the note alone, and the next message gets the first answer.
- **Only me.** As Ana choose `New message`, then `app as ana click "getByRole('button', { name: 'Who sees this thread: Shared' })"` and `app as ana click "getByRole('menuitemradio', { name: /^Only me/ })"`. Run `tell ana "Bonuses only for me?"`. Her list has the thread with a lock. After `app as mira reload`, Mira’s list does not have it, and its address gives her `This item is unavailable`, although she owns the workspace.
- **Without the role.** A third member without Finance finds `No agents yet`, and `$DESK` gives them `This item is unavailable`. Take Ana out of Finance while her thread is open: the same appears without a reload.
- **Who can edit.** Run `app as mira goto "$DESK/settings/roles"`. Turning on `Finance can edit` and `Save roles` lets Ana open `Settings`. In `New agent` as a member, `You cannot change this agent once it is saved` warns before saving, and `Let Finance edit it` chooses the role. Taking away every reading role asks `Let everyone use Payroll desk?` first.
- **Two editors.** Change a switch as Ana without saving. Save another choice as Mira, then choose `Save roles` as Ana. `app see ana "Someone else changed these roles"` finds the alert with what is saved now, and her switches are as she left them. `Discard my changes` shows Mira’s choice and `Save over it` saves Ana’s. If Mira saves while Ana’s `Let everyone use …?` is open, `Confirm` closes it and shows the same alert, and nothing is saved until `Save over it` and a new confirmation.
- **Role in use.** In `Settings`, `Roles`, delete Finance as Mira. `app see mira "Payroll desk"` finds the refusal, which names the agents that have the role.
- **Copy.** In `General` of a private agent choose `Copy as public agent`. A teammate it is shared with finds the same under `Actions for Helper` at the top of its chat, and copies the version they have. The dialog opens with its name, face, instructions and model, on `Public`. `Create agent` makes a second agent and leaves the private one. The toast says `A public copy of Helper is ready.`
- **Note.** Run `choose ana "Actions for Payroll desk" "What it knows about you"`. `app see ana "It knows nothing about you yet."` finds the empty note. Run `app as ana fill "getByLabel('Note')" "I like short answers."` and `app as ana click "getByRole('button', { name: 'Save' })"`. `app see ana "Last changed by Ana Rivera"` finds it. The same address shows Mira an empty note, although she owns the workspace. Change it in a second tab of Ana while the first has other words unsaved. `Save` in the first shows `The note changed while you were writing` with the newer text, and her words are still there. `Clear` and `confirm ana "Clear note"` empty it, and saving only spaces asks the same. If the note changes in the second tab while the question is open, `app see ana "nothing was cleared"` finds the refusal and the newer text. `pnpm run test:e2e agent-pages.spec.ts` proves that unsaved words stay to copy when the agent is no longer shared, and that those in a note, a page or a new agent do when someone loses the workspace. `pnpm run test:db notes.db` proves what a model gets.
- **Remember.** Run `use_model scribe` and `tell ana "Remember that Ana likes tables"` in a Shared thread. `Updated a note` opens to `Updated its note about you` with the link `Open the note`. Mira sees `Updated its note about Ana Rivera` there without a link. Neither line opens. `pnpm run test:db writing-tools.db` proves what a model gets, and that a cleared note leaves no word in the stored threads.
- **Proof.** Run `app proof` for the list, the dialog, the open face list, the update banner, each tab of the settings, the conflict, the missing model, the roles of a public agent, their conflict, a shared thread with two names and a note and the `Shared` or `Only me` menu, on a desktop and a phone.

## Gotchas

- Wait with `app see` after `goto` before the first click. A click right after it finds nothing.
- Whoever makes a public agent cannot change it afterwards unless they are an admin or in a role that edits it.
- A public agent answers with its own roles, so everyone who can use it gets the same answer. The owner uses every public agent but sees no Only me thread of anyone else.
- `Shared` or `Only me` is fixed with the first message. An open thread only says which it is.
- Someone who loses a role keeps their Only me threads, hidden until they have the role again. Leaving the workspace deletes them.

- A teammate stays on the version they have. Only its maker always works with the newest.
- A run keeps the version it began with, also after `Continue`. The next message takes the newest one its person has.
- An open window learns about a newer version when it gets focus or reloads.
- The owner and admins cannot share an agent with themselves.
- When its maker leaves, the agent stays with the teammates who have it, and admins look after it.
