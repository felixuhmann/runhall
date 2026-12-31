# Computers

A person sends files with a message to an agent, and everyone who sees the thread can download them. Each agent has a computer in Docker that keeps files and programs. The agent runs commands there and attaches files to its answer. Its settings show how the computer is and wake it up.

## Sub-features

- `attach` chooses, pastes or drops files at the message box and shows each upload. A failed one can be tried again or removed.
- `send` puts the files under the message, which needs no words. The box is locked while the first message is on its way. If the message does not arrive, its text and files are back.
- `download` saves a file. It never opens in the browser.
- `shared` says at `Only me` that everyone who uses a public agent shares its computer.
- `refuse` says why a dropped or pasted file cannot be added.
- `state` says whether the computer is asleep, waking up or awake, how much its files take, and why it could not wake up.
- `wake` starts it.
- `lost` says that its files are gone and asks before it starts with an empty home folder.
- `command` names a command while it runs. It opens to show all of it with the end of its output, and later how it ended.
- `long` lets a command go on after the agent has stopped waiting. It can look again or end it. The thread shows the command as it stands now, with a `Stop` for it alone.
- `stop-command` ends the commands of the thread and of all tasks below it, also of finished ones.
- `attached` shows the files of an agent under its answer.
- `handed-over` shows the files that an agent sent with a task in the thread of the task, and those that came back below `Results came back`.
- `skill-script` runs a script of a loaded skill as a command.
- `rules` sets `Run commands` and `Attach files` to `On`, `Ask` or `Off`. A card shows the command as it will run.
- `website` opens a page in the tab of this thread, reads it and acts on an element. It shows the website and action in the work of the agent.
- `pictures` tests whether a model can read a picture. Only those that can get tools for looking at the page and using the desktop. Their pictures can be downloaded from the thread.
- `watch` opens the live screen, with a small view in the thread while the agent works.
- `resize` drags the edge of the panel. The browser remembers the width, and the chat keeps enough to read and write in.
- `full-screen` fills the window with the same picture. `Take over` opens it at once and `Hand back` closes it. Without room for the chat and the computer beside each other, as on a phone, the panel always fills the window.
- `takeover` gives one person control and hides the screen from everyone else. A request to take over brings the agent back after hand-back or 5 idle minutes.
- `teach` records what a person shows in the browser, with the time and the number of actions. `Cancel` keeps nothing.
- `draft` shows the draft of a skill beside what the person did. It may ask one question first. `Save` makes it a skill for the team or only for them, `Discard` deletes it, and only that person can open it.
- `without-docker` says why there is no computer and why no files can be added.

## How to get to it (user POV)

- `Add files` is the paper clip at the bottom left of the message box of an agent.
- The computer is under `Settings`, `Computer`. Someone who cannot change the agent finds `Computer` at the top right of its chat instead, with that tab alone.

- Choose `Computer` above the message box to watch. A request to take over has `Open computer` on its card. The picture opens beside the thread, where the list of threads folds away until it closes, or over the whole window when there is no room for both. `Full screen` is at its top. For a public agent, read who shares the desktop and choose `Watch the computer` or `Take over` before a picture appears. The panel names the person using it and offers `Take over` or `Hand back`.
- `Teach a task` is in the same panel for whoever can take over. `Done` opens the draft. While drafts are open, `Drafts` with their number stands beside `Computer` in the thread and lists them.
- Model settings say whether the model sees pictures. Under the agent’s `Tools`, each browser and desktop action has its own rule.

## Driving it with verify-app

Preconditions:

- `pnpm run computer` has built the image. Mira owns the workspace at `$BRAIN`, Ana is a member, and `$DESK` is a public agent both can use, as in [Agents](agents.md).

```sh
attach() { # person, path of a file
  app as "$1" click "getByRole('button', { name: 'Add files' })"
  app as "$1" upload "$2"
}
```

- **Attach and send.** Write a small file `.local/verify/wages.csv`. Run `app as mira goto "$DESK"`, `app see mira "Message"` and `attach mira .local/verify/wages.csv`. `app see mira "Remove wages.csv"` finds it at the box. Run `tell mira "Check this"`. `app see mira "Download wages.csv"` finds it under the message.
- **Without words.** Attach another file and choose `Send` with an empty box. The thread shows the file alone. A new thread that starts like this has the name of the file in the list on the right.
- **Second view.** Open the same thread as Ana. `app as ana click "getByRole('link', { name: 'Download wages.csv' })"` saves the file. Send another `wages.csv` as Ana. It is called `wages 2.csv`.
- **Too large.** `mkfile -n 26m .local/verify/large.bin` and attach it. `app see mira "large.bin was left out"` finds the reason.
- **Locked.** Open a new thread and slow its first message down with `app as mira run-code "async page => { await page.route('**/conversations/*', async (route) => { await new Promise((done) => setTimeout(done, 9000)); await route.continue(); }, { times: 1 }); }"`. Send a message. Until the thread opens, the box takes no text and no file.
- **Shared.** Choose who sees the thread in the message box. `app see mira "shares its computer"` finds the sentence at `Only me`.
- **Wake.** Run `app as ana goto "$DESK"` and `app as ana click "getByRole('main').getByRole('link', { name: 'Computer' })"`. `app see ana "Asleep"`, then choose `Wake up`. `app see ana "Awake"` finds the result, and `app see ana "Its files take"` the size a moment later. After `app as mira goto "$DESK/settings/computer"`, `app see mira "Awake"` finds the same computer.
- **Sleep.** Run `app computer sleep "$DESK"`. Both see `Asleep` within five seconds.
- **Commands.** Choose the model `follows` for the agent. It makes the calls that a message lists as steps after `Calls:`. In `$DESK`, attach `wages.csv` and `tell mira 'Calls: [[{"name":"run_command","input":{"command":"for i in 1 2 3 4 5 6; do echo line $i; sleep 1; done; cp inputs/*/wages.csv ~/copy.csv"}}],[{"name":"attach_file","input":{"path":"~/copy.csv"}}]]'`. `app see mira "Running for i in"` finds it while it runs. Choose that line, and the output grows. At the end `app see mira "Download copy.csv"` finds the file under the answer. As Ana, open the thread and the line `Ran 1 command and attached 1 file`.
- **Handed over.** In `$DESK`, `tell mira 'Calls: [[{"name":"run_command","input":{"command":"echo 1 > may.csv"}}],[{"name":"delegate","input":{"tasks":[{"title":"Sum","task":"Calls: [[{\"name\":\"attach_file\",\"input\":{\"path\":\"~/copy.csv\"}}]]","files":["may.csv"]}]}}]]'`. `app see mira "Download copy.csv"` finds the file below `Results came back`. Open the task. `app see mira "Download may.csv"` finds the one that went with it.
- **Skill script.** With `push` from [Skills](skills.md), push `{"count/SKILL.md":"---\nname: count\ndescription: Counts\n---\nRun scripts/count.sh.","count/scripts/count.sh*":"#!/bin/sh\necho 3 lines"}` and install it. In `$DESK`, `tell mira 'Calls: [[{"name":"load_skill","input":{"name":"count"}}],[{"name":"run_command","input":{"command":"skills/*/count/scripts/count.sh"}}]]'`. `Ran 1 command` opens to `3 lines`.
- **How it ended.** Send `exit 3`, `true` and `sleep 600` as commands, and choose `Stop` during the last one. The lines end with `Failed with exit code 3`, nothing and `Stopped`. Add `"wait":0` to `sleep 600`. Below `Ran 1 command` stands `Running sleep 600` with `Stop`, also for a teammate. Choose it, and the line ends with `Stopped`.
- **Ask.** Set `Run commands` to `Ask` under `Settings`, `Tools`. The card shows the whole command. Choose `Allow once`.
- **Lost.** Run `NAME=$(app computer lose "$DESK")`. It removes the container and the volume. Choose `Wake up` as Mira. `app see mira "The files of this computer are gone"` finds the alert. A command says `Did not run` and why. Choose `Start with an empty computer` and `confirm mira "Start empty"`. `app see mira "Awake"` finds the new one.
- **Removed.** Delete the agent as Mira. Within a minute `docker ps --all --filter name="$NAME"` lists nothing.
- **Pictures.** Add `follows` and `follows-thinking`. Only the first says it can see pictures. In a thread on it, send `Calls: [[{"name":"screen_look","input":{}}]]`. Open the work above the answer and download the picture. The second model has only the page text tools.
- **Sign in.** Use the form and the message from “the agent fills a form” in [the computer journeys](../../../../e2e/computers.spec.ts). With `follows`, choose `Computer` and check for the shared desktop warning before watching. Choose `Watch the computer`, then close the panel while it works. The small picture opens it again. Open the thread as Ana too. As Mira choose `Open computer` from the Inbox, check the sharing warning and choose `Open thread`. On both cards choose `Open computer`. As Ana choose `Watch the computer`. Both see April on the form and the warning about accounts. Write a draft beside the picture. On a phone choose `Actual size`, drag to move around, then choose `Fit`. Choose `Take over` as Mira. Ana sees only who has control. The picture has focus and a hint explains how to leave it. Press Tab and Shift+Tab. Focus stays in the picture. Type a wrong digit and press Esc once to clear it. Type six digits on the computer and press Enter. Press Esc twice. Focus moves to `Hand back` and the hint disappears. Press Enter. Both see the April payroll answer, also after a reload. No digits appear in the thread.
- **Bigger.** Open the computer at 1440 pixels. Drag its left edge or focus it and press the arrow keys, then close the panel, reload and open it: the width is the same. Choose `Take over`. The panel fills the window, and Tab reaches nothing outside it. Type into the page, choose `Leave full screen`, drag the edge and choose `Full screen`. The text is there and `You have control` stays all the time. Press Esc once, and the page gets it. Press it twice, and the focus is on `Hand back`. Press Enter, and the panel is beside the chat again. While you only watch in full screen, one Esc leaves it. Make the window as narrow as a phone and wide again, watching and in control: Tab still reaches nothing outside the panel. When a teammate’s message in the same thread makes the agent ask a question, `1 request is waiting` appears there, and `Show` leads to the card. `pnpm run test:e2e computers.spec.ts` proves this, with one connection throughout and the pointer in the right place at each size.
- **Slow form.** Submit a form that takes a few seconds to answer and choose `Hand back` at once. The button shows a spinner and Ana still sees who has control. The agent’s first read shows the receipt. Check that the site received one order. The [takeover tests](../../../../packages/computer/test/takeover.computer.test.ts) also cover a site that never answers.
- **Access.** While Ana has control, remove her from the workspace. Her picture disappears and Mira can take over at once. Open an Only me thread as Mira. Ana cannot open its screen.
- **Idle.** Take over again in a new thread, sign in and close the tab. After five minutes without input the answer arrives in the other window. Use `app computer sleep "$DESK"` on a site with persistent sign-ins, wake the computer and open the site again.
- **Proof of the desktop.** Save the model details, working thumbnail, request, watching, private screen, control, hand-back and revoked access under `14/`. Check at desktop and phone widths, in light and dark.
- **Teach.** Use the site and the message from “a person teaches a task” in [the computer journeys](../../../../e2e/computers.spec.ts) with `follows`. Open the thread as Mira, choose `Computer` and `Teach a task`. `app see mira "Recording 0:"` finds the clock. Choose `Cancel`, and `Teach a task` is back. Choose it again. The customer field has the focus, so type a name, press Tab, type a password and press Enter. On the next page type an amount, then press Tab and Enter. The clock counts the actions. Ana sees only who has control. When a recording ends by itself, or its person hands back in another window, the panel says `Recording ended` and keeps `Done` and `Cancel` for five minutes, also while Ana has control. Choose `Done` while a page hangs, and the panel says that a page did not answer. `Done` works once the page goes on or is closed, and `Cancel` always does.
- **Draft.** Choose `Done`. `app see mira "What you did"` finds the list beside the form. The password is in neither, although the next page repeats it. The steps say where a person takes over. Type `Ask me` into a field of the recording to get a question first, with `Answer` and `Skip`. Open the address of the draft as Ana. `app see ana "This item is unavailable"` finds the refusal. `Team` is chosen for a public agent and `Mine` for a private one. Name the skill `send-order` and choose `Save`. `app see mira "send-order is ready"` finds it on the page of the skill, and `Drafts` is gone from the thread. A name that is taken keeps the draft and says so. In another draft, `Discard` asks first and leads back to the thread.
- **Use it.** Add the file `check.sh` of the same journey to a draft before `Save`, then send the second message as Ana. The agent loads the skill, runs the file on its computer, asks Ana to take over for the password and sends the order for another customer.
- **Proof of teaching.** Save the button, the clock, the question, writing, the draft, a failed draft, saving, a name that is taken and discarding under `15/`, on a desktop and a phone, light and dark.
- **Without Docker.** Add `DOCKER_SOCKET=` and `COMPUTER_IMAGE=` in front of `app up`. `app see mira "There are no computers here"` finds the reason in the settings, and `Add files` is disabled and says why.
- **Proof.** Run `app proof` for the box with files, a failed upload, the message with files, a command while it runs and in each way it ends, its card, an attached file, and each state of the computer, on a desktop and a phone, light and dark.

## Gotchas

- Never pick a container by its age, its image or its name alone, because other checkouts and installations have computers in the same Docker. `app computer` finds the one of an agent in the database of this copy, and changes nothing unless the container and the volume carry its ID and the label of this installation. It refuses an agent with several computers.
- The first start and the first one after an update take longer, because the container is made again.
- `app down` removes the computers of this copy.
