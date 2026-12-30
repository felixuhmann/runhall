# Routines

A person asks an agent for something regular, such as “every Friday at 4, summarize my projects”. The agent keeps a routine, and from then on the work begins by itself. Each run is a thread that people see only when there is something to say.

## Sub-features

- `create` is one message to the agent. The line `Created routine` with the name of the routine follows, without a card.
- `change` is another message. The line `Updated routine` follows. `Edit` in the panel puts `Edit your routine “…”:` into the message box.
- `panel` opens beside the chat from that name, or from the list. It has a switch with the next run, the instruction, when it runs, who can use it and its last runs. The address has it, so Back and a reload work.
- `list` shows the routines of an agent above its threads, each with its times and a switch. It is there once the agent has a routine.
- `pause` is the switch. A time that passes meanwhile starts nothing, and switching it on says when the next run is.
- `run-now` starts one at once and leaves the times as they are. While the last run works, it says so.
- `run` is a thread that begins with `Started by itself` or `Started by hand`, which opens the instruction it had. Its bar has the time and `Open routine`.
- `quiet` keeps a run with nothing to say out of the threads and the inbox. Only `Last runs` leads to it. A flagged result, a card, a pause or a message there brings it into the list, and so does a card or a pause in a task below it.
- `who` is Only me, or everyone with access to a public agent, who can then also switch, run and delete it.
- `delete` asks first. Every run that works stops with its tasks, except in a thread where a person wrote or answered. Nobody can undo it.
- `too-close` is what the agent hears when two times of one start are less than 15 minutes apart.

## How to get to it (user POV)

- Ask an agent for something regular, then choose the name in the line.
- Open an agent. Its routines stand above its threads on the right. Below 1024 pixels they are behind `Threads`.
- In the thread of a run, choose `Open routine`.

## Driving it with verify-app

Preconditions:

- Mira owns the workspace at `$BRAIN` and Ana is a member. `use_model` from [Conversations](conversations.md) and `tell` from [Agents](agents.md) run in the same shell. Run `use_model teammate`. Create a public agent named Cleo and keep its path in `AGENT`.

```sh
in_minutes() { # minutes from now, prints the time in Vienna
  node -p "new Date(Date.now() + $1 * 60000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Vienna' })"
}
new_routine() { # person, name, instruction, time
  app as "$1" goto "$AGENT"
  tell "$1" "Please. Calls: $(node -p 'JSON.stringify([{ name: "save_routine", input: { name: process.argv[1], instruction: process.argv[2], when: [{ on: "time", days: { week: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] }, times: { at: [process.argv[3]] }, timeZone: "Europe/Vienna" }] } }])' "$2" "$3" "$4")"
  app see "$1" "Created routine"
}
FLAG='Look at the projects. Calls: [{"name":"flag_result","input":{"line":"Two projects moved this week"}}]'
```

- **Create.** Run `new_routine mira "Quiet projects" "$FLAG" "$(in_minutes 2)"` and `app as mira click "getByRole('link', { name: 'Quiet projects', exact: true })"`. The panel has the instruction, `Every day at` with the time, `Vienna time`, `Everyone with access to Cleo` and `No runs yet`. After `app as mira reload` it is still open.
- **By itself.** Run `app as ana goto "$AGENT"` and wait for the time. Within ten seconds and the length of the run, the thread `Quiet projects` stands in Ana’s list with a clock. Open it. `app see ana "Started by itself"` finds how it began, and `Open routine` opens the panel. `Two projects moved this week` is in Mira’s inbox and not in Ana’s.
- **Pause.** Run `new_routine mira "Contacts" "Look at the contacts." "$(in_minutes 2)"`. As Ana run `app as ana click "getByRole('region', { name: 'Routines' }).getByRole('switch', { name: 'Contacts' })"`. The row says `Paused`. Wait until the time has passed and switch it on. The panel says `Next run: Tomorrow` with the time and `No runs yet`, also a minute later.
- **Quiet.** Open `Contacts` and choose `Run now`. `Last runs` has it with `Working` and then `Done`, and the list of threads does not. Choose the run and write a message. Then it is in the list.
- **Question of a task.** Create a routine whose instruction ends with `Calls: [{"name":"delegate","input":{"tasks":[{"title":"Figures","task":"Task now.\nCalls: [{\"name\":\"ask_person\",\"input\":{\"questions\":[{\"question\":\"Which month?\",\"choices\":[\"May\",\"June\"]}]}}]"}]}}]` and choose `Run now`. `Last runs` says `Waiting for a person`. The thread of the run comes into the list with `Waiting`, also for Ana, and Mira’s inbox has the question.
- **Too close.** Create one for Mondays at `09:00` and `09:10`. The answer of the tool says `Leave at least 15 minutes between two starts`, and there is no new routine.
- **Change.** Choose `Edit`. The message box says `Edit your routine “Contacts”:` with the cursor behind it. With the ID behind `routine=` in the address, tell Cleo `Calls: [{"name":"save_routine","input":{"routineId":"<ID>","name":"Contacts without email"}}]`. The line says `Updated routine`, and the panel and the list have the new name.
- **Only me.** Choose `Only me` before the first message to Cleo and create one. The panel says who can use it, and Ana’s list does not have it.
- **Delete.** Choose `Delete` in the panel and confirm. The panel closes, and the row is gone for Ana within five seconds. The question says that a run which is working stops, unless someone wrote in it.
- **A real model.** Connect one as in [Models](models.md), and write “Every Friday at 4, summarize my projects”, then “make it 5”. There is one routine, first with 16:00 and then with 17:00.
- **Proof.** Run `app proof` for the line, the panel, the list, a run and the inbox, on a desktop and after `app as mira resize 390 844`.

## Gotchas

- The clock is in the worker. `/api/health` at the address that `app up` prints says when it last looked. More than ten seconds ago means that no worker runs.
- A run without a model pauses, and then it is in the list and in the inbox.
- A new time passes without a run while the last run works, waits for an answer or is paused.
- `teammate` makes the calls in the instruction in each run. An instruction without calls says nothing.
