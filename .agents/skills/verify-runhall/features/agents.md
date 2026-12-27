# Agents

A member makes an agent for one kind of work, gives it a name, a face, instructions and a default model, and talks to it. They can share it with teammates, who use it with their own access. All agents here are private: each reads only what the person using it can read.

## Sub-features

- `create` makes an agent. Closing the dialog asks first once something was written.
- `face` is one emoji, from a searchable list or typed.
- `talk` starts a thread with it. Threads of an agent stay beside it and never appear in `Ask`. Everything in [Ask](ask.md) about steps, `Stop`, `Continue` and models works here too.
- `edit` saves a new version for new instructions or another model. A new name or face applies to everyone at once.
- `conflict` keeps both texts when two people edit at the same time.
- `share` gives it to teammates. `stop-sharing` ends its work for one of them and hides the agent and their threads until it is shared again.
- `update` lets a teammate look at what a newer version changes, and take it when they want.
- `restore` adds an old version again as the newest.
- `no-model` says when the default model was removed and asks for one. Nothing replaces it silently.
- `admin` lets the owner and admins change or delete agents that are not shared with them, without using them.
- `delete` removes the agent and every thread with it, for everyone.

## How to get to it (user POV)

- Choose `Agents` in the sidebar, between `Company brain` and `Ask`. The overview lists every agent once, and `New version` marks those with a newer one. `New agent` is at the top right.
- Choosing one opens a new message with its threads in the panel. The panel also leads to the other agents, with a dot on those with a newer version. `All agents` leads back.
- `Settings` at the top right is there for its maker, the owner and admins. It has `General`, `Sharing` and `Versions`. `Delete agent` is at the end of `General`.
- Agents that an owner or admin can only change stand under `Agents of teammates` and open on their settings.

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

- **Create.** Run `app as mira goto "$BRAIN/agents"` and `app as mira click "getByRole('button', { name: 'New agent' })"`. Fill `Name` with `Finance` and `Instructions` with `Prepare payroll. Say “Version one.”`. Run `app as mira press Escape`. `app see mira "Leave without saving?"` finds the question. Choose `Keep editing`, then `Create agent`. `app see mira "You made it"` finds the agent. Keep its path with `AGENT=$(address_of mira)`.
- **Face.** In the dialog, run `app as mira click "getByRole('combobox', { name: /^Face/ })"`, `app as mira type "payroll"` and `app as mira press Enter`. The button shows an abacus. Typing `🦩` instead takes that one.
- **Talk.** Run `tell mira "Hello"`. `app see mira "Version one."` finds the answer and the panel lists the thread. After `app as mira goto "$BRAIN/brain/ask"`, the list there does not have it.
- **Share.** Run `app as mira goto "$AGENT/settings/sharing"`, `app as mira click "getByRole('button', { name: 'Share', exact: true })"`, `app as mira click "getByRole('option', { name: /Ana Rivera/ })"` and `app as mira click "getByRole('dialog').getByRole('button', { name: 'Share' })"`. After `app as ana goto "$AGENT"` and `tell ana "Hello from Ana"`, `app see ana "Version one."` finds her answer. She sees none of Mira’s threads and no `Settings` at the top.
- **Update.** Run `app as mira goto "$AGENT/settings"`, change `Version one.` to `Version two.` and choose `Save changes`. `app see mira "when they choose Update"` finds the notice. After `app as ana reload`, `app see ana "Mira Klein changed this agent"` finds the notice. Tell it something: it still says `Version one.` `What changed` shows both versions side by side. Choose `Update` there or in the notice. `app see ana "New messages use version 2"` finds the result. Tell it something again: `Version two.`
- **Restore.** Run `tab mira Versions` and `app as mira click "getByRole('button', { name: 'Restore version 1' })"`. `app see mira "Version 1 is back as version 3"` finds the notice, and version 3 says `Same as version 1`.
- **Conflict.** Open `$AGENT/settings` in two tabs of Mira. Save in one. Change something in the other and save. `app see mira "Someone else changed this agent"` finds the alert above the form and the text is still there. `Discard my changes` shows the newer one and `Save over it` keeps the text on screen.
- **No model.** Remove `obeys` as Mira in Models, with another model left. After `app as ana goto "$AGENT"`, `app see ana "has no model of its own"` finds the notice. Sending keeps the text until a model is picked.
- **Stop sharing.** Pick `slow-researcher` as Ana, run `tell ana "Work for a while"` and `app see ana "Thought 2."`. As Mira choose `Stop sharing` beside Ana and `confirm mira "Stop sharing"`. `app see ana "This item is unavailable"` finds that it is gone while it worked. Share it again. Ana’s thread is back and says `Stopped`.
- **Admin.** Make a third person an admin. Their `Agents` lists Finance under `Agents of teammates`. `$AGENT` leads them to its settings, without `Open chat`.
- **Delete.** Run `tab mira General`, choose `Delete agent` and `confirm mira "Delete agent"`. `app see mira "Finance was deleted"` finds the notice. After `app as ana goto "$AGENT"`, `app see ana "This item is unavailable"`.
- **Proof.** Run `app proof` for the list, the dialog, the open face list, the update banner, each tab of the settings, the conflict and the missing model, on a desktop and a phone.

## Gotchas

- A teammate stays on the version they have. Only its maker always works with the newest.
- A run keeps the version it began with, also after `Continue`. The next message takes the newest one its person has.
- An open window learns about a newer version when it gets focus or reloads.
- The owner and admins cannot share an agent with themselves.
- When its maker leaves, the agent stays with the teammates who have it, and admins look after it.
