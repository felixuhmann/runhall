# Your devices

A person connects their own computer to a workspace with a command, a link and a code. They see whether it is online and can disconnect it. Nobody else sees it. In an Only me thread, an agent can think there.

## Sub-features

- `command` shows what to run on the computer and copies it.
- `connect` names the computer and the account, takes the code and allows it for one workspace. Someone in several workspaces chooses one.
- `sign-in` asks a signed-out person to sign in first and returns to the link.
- `wrong-code` says how many tries are left. After five the request is over, also for the right code.
- `over` says that a link was used, refused or is too old.
- `refuse` ends the request with `Do not allow`, and the command ends too.
- `other-account` notices that someone else has signed in since the page opened.
- `state` says online or offline, and since when, without a reload.
- `next` says under the devices what comes after connecting, with a link to a new Only me thread. It is there once a coding tool on one of them is ready.
- `disconnect` stops the runner and removes it from the computer. One that is off does that when it is on again. The question before it names the folder where the files of the threads stay.
- `leave` does the same when the person leaves the workspace or is removed.
- `autostart` starts the runner at login and again after a crash.
- `pick` offers the models of a device in an Only me thread, with who pays. A Shared thread does not have them, and the picker says so to whoever has a device. One that is offline says so and can still be picked.
- `turn` answers with the same steps, cards and pages as on a model of the workspace. The row of the thread shows the device.
- `message` reads what a person writes while the agent works, after the call under way. No call runs twice.
- `pictures` shows the model the screen of the computer of its agent, with Claude Code and with Codex.
- `last` starts the next Only me thread with this agent on the same model.
- `free` adds nothing to Spending. **Your usage** shows it under [**Your plans**](spending.md) to the person alone.
- `claude` says under each device who pays for Claude Code there: a plan, an API key or a cloud account. It also says when Claude Code is missing, too old or not signed in.
- `codex` says under each device whether Codex uses the ChatGPT plan, and shows the command that signs in or out. It also says when Codex is missing or too old, and when OpenAI did not say which models there are. Its threads keep their model then, and a new one cannot start with it.
- `chatgpt` signs in on a page of the computer itself, with a box for work in the background, and offers to sign out there. A second sign-in of the same account shows that the consent is on, with `Switch it off`, and has no box and no second welcome.
- `usage` names the ChatGPT plan by the picker while a thread uses Codex, and links to ChatGPT’s page about usage. A pause of the plan has the same link before **Continue**.
- `mac` asks with a card before Claude Code or Codex changes something on the computer or reads outside the folder of the thread. Allow counts once, for exactly that call in the same folder. The card names the folder on the computer where the call runs.
- `mac-history` keeps each call on the computer with its result under **Worked on your own computer**, with keys masked and long text cut.
- `mac-stop` ends a command there and says that a part of it may have been done.
- `waits` keeps the work of a thread whose device is away and goes on by itself when it is back. The row, the list of an issue and the thread say so. A card that someone allows meanwhile says that it happens when the device is back.
- `plan` pauses with the reason when the plan or key does not work: signed out, used up with the time of the reset, paid extra usage with **Try again**, or refused as a third-party app. After extra usage it says that a new message goes on too and can cost money.
- `company` goes on in the same thread with a model of the workspace. The dialog says who pays, names the cards that close and has no model picked. The device cannot write any more. For a later message it can be picked again.
- `tasks` keeps what an agent hands over on the same device and model. Each row says by itself whether it waits for the device or why the plan paused it. **Continue** or **Try again** on a paused one opens it, with `company` for this one alone. Once extra usage was paid anywhere in a thread or its tasks, each of them pauses before its next request, and one **Try again** goes on with all. When every task waits for the device, the thread says so in the list.
- `start` starts a thread from one on the device, on the same device and model. `message_thread` wakes a task there.
- `draft` writes the draft of a skill on the device of the thread. With the device off or a plan that refuses, the page says so and has **Try again**.
- `look-back` lets a private agent learn from longer work on the device, with a line in the thread and nothing in Spending.
- `lost` pauses a thread whose device was disconnected and asks for another model, because the model was removed or the device disconnected. One whose device no longer offers its model asks for another too, also when nothing is under way. In the middle of work the composer then has only models of devices, and `company` is beside it.

## How to get to it (user POV)

- Choose your picture at the bottom of the sidebar, then `Your devices`.
- The command prints the link. Outside of this skill it opens the browser by itself.

## Driving it with verify-app

Preconditions:

- Mira owns the workspace at `$W`. Ana and Sam have joined it, as in [Members](members.md).

`app runner <name> "<command>"` runs the command as a computer of its own, below `.local/verify/runners/<name>`. It uses `--foreground`, so it touches neither the services nor the npm cache of your computer. `app runner <name> --sleep` stops its process like a closed lid, and `--wake` lets it go on. `app runner <name>` prints what it said since. `app down` ends and removes them all.

```sh
command_of() { # person on Your devices, prints the command
  app as "$1" --raw eval "[...document.querySelectorAll('code')].at(-1).textContent" | tr -d '"'
}
said() { # computer, Open or Code, prints the link or the code
  app runner "$1" | sed -nE "s/^ *$2 +//p"
}
allow() { # person on the page of the link, code
  app as "$1" fill "getByLabel('Code')" "$2"
  app as "$1" click "getByRole('button', { name: 'Allow', exact: true })"
}
```

- **Command.** Run `choose sam "Sam Ortiz" "Your devices"` and `app see sam "Add a device"`. Then run `COMMAND=$(command_of sam)` and `app runner studio "$COMMAND"`. It prints a link and a code.
- **Wrong code.** Run `app as sam goto "$(said studio Open)"`, `app see sam "Connect a computer"` and `allow sam AAAA-AAAA`. `app see sam "You have 4 tries left"` finds the refusal.
- **Connect.** Run `allow sam "$(said studio Code)"`. `app see sam "Online"` finds the device.
- **Second view.** Run `app as ana goto "$W/settings/devices"`. `app see ana "Add a device"` finds the screen without a device. Mira sees none either.
- **Server restarts.** Save a file of the API. `app runner studio` prints `Offline` and `Online`, and Sam’s screen follows.
- **Used link.** Run `app as sam goto "$(said studio Open)"`. `app see sam "This request is over"` finds the notice.
- **Refuse.** Run `app runner laptop "$COMMAND"`, open its link as Sam and choose `Do not allow`. `app runner laptop` prints `Not connected`.
- **Disconnect.** Connect `laptop` too. Run `app as sam goto "$W/settings/devices"`, `app as sam click "getByRole('button', { name: 'Disconnect studio' })"` and `confirm sam Disconnect`. `app runner studio` ends with `Disconnected`, and `ls .local/verify/runners/studio/runhall/devices` is empty. `laptop` stays online.
- **Removed.** Remove Sam as in [Members](members.md). `app runner laptop` ends with `Disconnected`.
- **Scripted tool.** Run `app runner desk --scripted`, and connect it as Sam like the others. It offers a few of the [scripted models](../../../../apps/api/test/model-server.ts) as if a coding tool ran them. The program that people get has none of them.
- **Next.** Run `app see sam "Next, start an Only me thread"` on **Your devices** and choose `New Only me thread`. The message box of an agent opens with `Only me` chosen.
- **Pick.** Open a public agent as Sam. The model picker has no `desk`, and says that the models of your own computer are only in Only me threads. Mira does not see that line. Choose `Only me` and open it again. `desk · Scripted` is there with `Uses your plan`. Pick `steps-4`.
- **Turn.** Ask something. `app see sam "Done after 4 steps"` finds the answer, and the row of the thread has a laptop beside the icon of the model. Open the agent again and choose `Only me`. The box says `steps-4 · desk · Scripted`.
- **Message.** Pick `slow-researcher`, ask something, and write another message while it works. It stands below the step under way, and the answer comes after it. Each call is there once. With `codex`, allow the card and write before the command ends.
- **Pictures.** Pick `follows` with a computer from [Computers of agents](computers.md) and send `Calls: [{"name":"screen_look","input":{"area":null}}]`. The picture stands in the thread, and the turn ends with an answer.
- **Same work.** With the rule of `write_page` on `Ask`, pick `follows` and send `Calls: [[{"name":"search_pages","input":{"query":"costs"}}],[{"name":"write_page","input":{"title":"Report","body":"Costs fell.","readers":"everyone"}}]]`. A card opens. After `Allow`, the page exists once.
- **Free.** **Spending** has nothing of these threads. The same question on a model of the workspace adds its cost.
- **Lost.** Disconnect `desk` during `slow-researcher`. The thread pauses and asks for another model. Pick one of the workspace and choose `Continue`.
- **Waits.** Ask on `desk` with the model `slow-researcher` and run `app runner desk --sleep` while it works. After a minute `app see sam "Waiting for desk"` finds the notice, and the row says **Waiting**. A message now is added without an answer. Run `app runner desk --wake`. The thread goes on by itself and answers once. Ask another question while it sleeps. That one waits at once.
- **Plan.** Send `Refuse: limit`, `Refuse: extra_usage`, `Refuse: third_party` and `Refuse: signed_out`, each in a thread of its own. Each pauses with its own words, and extra usage has **Try again**. **Spending** stays the same.
- **Company.** Choose **Continue on company server** in one that waits. The button at the end is off until a model is picked. Pick one. It answers in the same Only me thread, and **Spending** has it. Wake the device. Nothing is added to the thread. The model picker offers `desk` for the next message. After `Refuse: extra_usage` that message pauses first and needs **Try again**.
- **Tasks.** Make two private agents, and pick `teammate` for the first. Send `Calls: [{"name":"delegate","input":{"tasks":[{"title":"Figures","task":"Calls: [{\"name\":\"ask_person\",\"input\":{\"questions\":[{\"question\":\"Which month?\",\"choices\":[\"May\",\"June\"]}]}}]","agentId":"<ID of the second>"},{"title":"Outline","task":"Refuse\u003a limit","agentId":"<ID of the second>"}]}}]`. The `\u003a` keeps the first agent from refusing itself. One row waits for a decision and the other says that the plan is used up. Run `app runner desk --sleep` and answer `May`. After about 30 seconds the row says `Waiting for desk`. After `--wake` its result comes back.
- **One task to the company.** `Continue` on the row of `Outline` opens it. Choose **Continue on company server** and a model there. Its result comes back once, the first thread stays on `desk`, and **Spending** has only this one answer.
- **Start a thread.** Pick `teammate` and send `Calls: [{"name":"start_thread","input":{"text":"Task about June"}}]`. The new thread is in the list with the laptop, and **Spending** stays the same.
- **Draft.** Follow **Teach** in [Computers of agents](computers.md) in a thread on `desk` with the model `follows`. The draft comes from there, and **Spending** stays the same. Run `app runner desk --sleep` before `Done` in another one. The page says `Waiting for` and the name of the computer, and after about 100 seconds `Your computer did not answer`. After `--wake`, **Try again** writes it.
- **Look back.** Pick `learner` in a private agent and follow **Look back** in [Agents](agents.md). `Learned:` appears, and **Spending** stays the same.
- **Disconnect with a task.** Disconnect `desk` while a row waits for it. The row and the thread above it say that the model was removed or its device disconnected.
- **Claude Code.** `e2e/devices.spec.ts` drives it without an account, against a stand-in for Anthropic’s API. By hand it needs the person’s own Claude Code, so ask them first, keep the turns short and use a small model. Run the command of **Your devices** yourself with `--foreground`, the real `HOME` and a `RUNHALL_HOME` below `.local/verify/runners/<name>`. `app runner` gives the computer a home of its own, where nobody is signed in.
- **Codex.** Run `app runner codex --codex`, and connect it as Sam like the others. It has the real Codex and a stand-in for OpenAI, so it needs no account. **Your devices** says `Codex · not signed in` with a command. Take the ID at the end of that command and run `app runner codex --sign-in <ID>`. Open its link as Sam. Without the box, the page does not go on. With it, `Continue with ChatGPT` ends with `You’re using your ChatGPT plan`, and the device says `Using ChatGPT plan`.
- **Work with Codex.** In an Only me thread pick `GPT-6.2 Sol` and send anything. A card has the text of `offer.txt` with a masked password. After `Allow once` the file exists below `.local/verify/runners/codex/runhall/devices`. The next message pauses with `ChatGPT takes no more requests`, and `Manage usage` stands before `Continue`, with **Continue on company server** beside it. **Waits** and **Company** work as with the scripted tool. After **Disconnect** in a pause, **Continue** is off until a model is picked, and `Pick a model first.` says why.
- **A real ChatGPT plan** needs the person themselves. Never sign in for them.
- **Who pays.** **Your devices** and the picker name the plan. For a key, connect a second computer with a temporary `HOME` that has a dummy key in `.claude/settings.json`. Both name the key, and a question pauses with `Claude Code is signed out on`. **Spending** stays empty. With a plan, **Your plans** in **Your usage** has the tokens that Claude Code itself says.
- **Right computer.** Ask for a script and its output without naming the Mac. The file is in the computer of the agent, and the folder of the thread below `RUNHALL_HOME` is empty.
- **Change on the Mac.** Put a file into that folder and ask to change it there. The card shows the old and the new text. After `Don’t allow` the file is the same. Ask again, choose `Allow once`, and it changed once.
- **Outside the folder.** Name a file somewhere else. Both the reading tool and `cat` ask first.
- **Mask and cut.** Let it read 20 KB with a made-up key. Neither `pg_dump` nor the logs have the key, and the result ends with `Cut here`. Allow Claude Code `cat ../../device.json` too. The key of the device is `[masked]`.
- **Code stays code.** Ask for a script in the computer of the agent that has `token = os.environ["MY_TOKEN"]`, and for a page with it. Both have that line as it is.
- **Stop.** Allow `sleep 45 && touch marker.txt` and press `Stop`. `pgrep -f "sleep 45"` finds nothing, and the file never comes. Until then the card says `Doing it now`.
- **Proof.** Run `app proof` after each of them, such as `app proof sam devices/online`, and look at both screens at 1024 and 390 pixels.

## Gotchas

- The model picker opens on the connection in use. With several, choose `desk · Scripted` before a model with a name that the workspace has too.
- Claude Code keeps a session for each thread below `~/.claude/projects`. Afterwards remove the ones whose names contain `verify-runners`, and nothing else there.
- Paid extra usage or a refusal as a third-party app ends a run by hand at once. Report it.
- Real autostart is not part of a normal run, because it changes the computer you work on. When `apps/runner/src/device/autostart.ts` changes, run the command once without `--foreground`, with a `RUNHALL_HOME` of its own. Look at `launchctl print gui/$UID/com.runhall.device.<id>`, kill the process, see it come back, and disconnect it. The job, its file and the folder are gone then.
- In production one address can ask ten times in ten minutes. The throwaway copy has no such limit. `Too many computers asked` means wait. It counts from the start of the API, so a restart clears it.
- A change in `apps/runner` needs `app down` and `app up`, because the API reads the build when it starts.
- A computer that loses its power shows as offline after 30 seconds, not at once.
