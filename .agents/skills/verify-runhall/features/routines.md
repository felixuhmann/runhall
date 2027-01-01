# Routines

A person asks an agent for something regular, such as “every Friday at 4, summarize my projects”. The agent keeps a routine, and from then on the work begins by itself. Each run is a thread that people see only when there is something to say. Or they ask it to “look again in an hour”, and it comes back once to the same thread. Or to do something whenever a deal is won or a new email comes in. The form does the same, except that what it adds always opens new threads.

## Sub-features

- `create` is one message to the agent. The line `Created routine` with the name of the routine follows, without a card.
- `form` is `New routine` on the page of routines. It has the agent, the name, the instruction, the starts, who it is for, and under `More` where it runs, the number of runs and who hears about it. Below the starts a sentence reads them back with the first run. What cannot be is said at its field. It fills a phone.
- `suggestion` is a card below an answer of the agent, which has an idea of its own. It says the whole instruction, when it runs, where it answers and who sees it, with `Dismiss`, `Edit` and `Add`. Nothing runs before a person adds it. Then the card says who added or dismissed it, for everyone.
- `suggested` is the group on the page of routines with the same ones. The name and `Add…` open the form with everything filled in, and `Add` is there. An agent has at most three open ones for the same people, and none twice.
- `examples` is `Example` beside `Blank` at the top of `New routine`. Each of the six fills the form and says which accounts the agent lacks. To someone who cannot edit the agent it says only which ones it needs. What was written in one is still there after looking at another.
- `from-thread` is `Make this a routine` in the menu of a thread. It writes a request into the message box and sends nothing.
- `repeat` is `Repeat…` in the menu of an issue. It opens the form with an instruction to add the same issue again.
- `change` is `Edit` on the page of a routine, in its row and in the panel. It opens the same form, which shows who it is for and where it answers without a choice. When someone else saved meanwhile, it says so and keeps what is written. Another message to the agent changes it too, with the line `Updated routine`.
- `in-chat` is `Create in chat` and `Change in chat`. They put what is written into the message box of the agent and save nothing.
- `hears` is who hears about a shared routine besides its owner, by name. They own the threads of its next runs, and have its requests, results and trouble in the inbox. One who leaves goes from the list.
- `panel` opens beside the chat from that name, or from the list. It has a switch with the next run, the instruction, when it runs, who can use it and its last runs. `Open its page` leads to its own page. The address has it, so Back and a reload work.
- `list` shows the routines of an agent above its threads, each with its times and a switch. A paused one says `Paused · Fridays at 16:00`. It is there once the agent has a routine.
- `page` is **Routines** below **All agents**, with every routine that this person can see. The groups are `Needs attention`, `Suggested`, `Scheduled`, `Paused` and `Finished`, each with its count, and the number beside **Routines** counts the first one. A row has the name, a lock for Only me, the times, the agent, the next time and the last run or what is wrong, the switch and a menu. Without a routine the page has `New routine` in the middle.
- `routine` is the page of one routine: a banner when something waits or went wrong, with what helps, then the instruction, the times, who can use it and all its runs. `Run now`, the switch and the menu with `Edit` and `Move to Trash` stand in the bar.
- `attention` is the same in the page and in the inbox. `Mark as read` in either place takes it out of both, for this person alone. Then the routine is in the group of its state again.
- `pause` is the switch. The page says `Paused by you`, or by whom. A time that passes meanwhile starts nothing, and switching it on says when the next run is.
- `run-now` starts one at once and leaves the times as they are. While the last run works, it says so. One by time or by hand that waits makes room.
- `run` is a thread that begins with `Started by itself`, `Started late` or `Started by hand`, which opens the instruction it had. Its bar has the time and `Open routine`.
- `comes-back` is a line above the thread that asked, with the time, the name of the routine and `Cancel`. At its time the agent answers in the thread below `Came back by itself`, and the line goes, in an open window without a reload, also in an Only me thread. While other work goes on there or is paused, the line says `once nothing else goes on here`. A run of its own that failed or waits for a computer makes room, unless a person continued it.
- `cancel` ends it. The panel says `Finished`, and its switch turns it on again while the time is still ahead.
- `runs` is a number of runs by time, by events or for something new. The panel says how many are left, and after the last one `Finished`.
- `event` is a start such as `When a deal is won` or `When an issue gets the label Bug`, with a flash instead of a clock. It has no next time, so the switch says only `Active`. It counts for what a person did, and not for what a run of a routine changed.
- `happened` is what began such a run, above its thread as `Started when Jay won the deal …`, in `Last runs`, and under `What happened` on the page. Several of them stand side by side.
- `change` as a start is such as `When Mail · read shows something new, every 15 minutes`, with an eye instead of a clock and with what the tool is asked below. It has no next time. A run of it says `Started because 2 things are new`, and `2 things are new` in the history. No screen shows what was read. A look without anything new leaves no trace.
- `cannot-look` is `Cannot look for what is new` under `Needs attention` and in the inbox, with the reason. A sign-in that ran out says so at the next look, and a server that does not answer after five.
- `limit` is `Missed` once an hour after 20 starts by events within an hour, in the history and in the inbox.
- `start-gone` is a routine whose label, stage, project or person was deleted. It is `Paused`, and the panel, the list and the page name what is gone, with `Edit` instead of `Try again`.
- `finished` has no switch once no time or run is left, and leaves the list above the threads. One that was paused when its last time passed stays there as `Paused`, also without a switch. A last time without a run says `Missed` in the inbox.
- `quiet` keeps a run with nothing to say out of the threads and the inbox. Only `Last runs` leads to it, and the search does not find it or its tasks. A flagged result, a card, a pause or a message there brings it into the list, and so does a card or a pause in a task below it.
- `works-for` is the person whose words the run has read last, also when it began for someone else. Their time zone counts, and what the agent makes or hands on is theirs. When a task reports or someone decides a card, the agent goes on for whoever had asked, also when others asked something in between.
- `who` is Only me, or everyone with access to a public agent, who can then also switch, run, delete and restore it. It never changes, and neither does where it answers. For other people or another place the agent adds a new routine.
- `history` is the five `Last runs` in the panel, and `Runs` on the page, 25 at a time with `Show older runs`. It has `Working`, `Waits for you`, `Waits for a person`, `Waits for a computer`, `Done`, `Stopped`, `Missed`, `Skipped`, `Expired` or `Failed`, and the reason below. One that a person started says `by hand`. While the routine is paused for the same reason, a run says only `Failed`. A time that brought no thread has no link.
- `expired` is the card of a run by time or by hand that nobody answered before the next one. It cannot be allowed any more. Cards stay open in a run that an event or a tool started, in a thread where a person wrote, and in the one where the routine answers.
- `allow-in-routine` stands under `More` on a card, and as a button on an expired one. The next runs use the tool without a card, also after a change of the instruction, and other routines still ask. `Ask again` on the card takes it back.
- `late` is one run for all times that passed while no worker ran, or while its thread was busy. After 12 hours it is `Missed`.
- `failed` is a run that paused. After five in a row the next time pauses the routine, and the panel says why.
- `trouble` is one line for the routine in the inbox of whoever it falls to. `Works without some of its tools` is there also when the last run of all found the sign-out, or `Run now` while the routine is paused. `Missed a run` stays until they read it, however many runs follow. `Did not start` means that its time passed more than two minutes ago and no run began, unless other work goes on in the thread where it answers. For a routine that looks for something new it means that the last real look is longer ago than its interval and an hour. When work in its thread is the reason, the line is `Waits for its thread`.
- `computer` is `Where it runs`, for an Only me routine that was asked for in a thread on one's own computer. One that comes back runs where its thread does.
- `delete` is `Move to Trash` and asks first. Every run that works or waits ends with its tasks and its cards, except in a thread where a person wrote or answered, or to which it came back.
- `trash` is the button `Trash` on the page of routines. It has what this person could delete, with the days left. A routine there never runs and is in no list, count, inbox or search. `Restore` brings it back with its history, `Paused`, or `Finished` when it was, also on the address of the routine. What happened or what a tool showed meanwhile starts nothing.
- `link` is `<routine:ID>` in pages, issues, comments, messages and answers. A pasted address becomes one in pages, issues and comments, and stays as it is in a message. It shows the name of now, or `A routine you cannot open`. It leads to the page, and beside a chat to the panel.
- `search` finds routines by name and instruction in the group `Routines` of the menu, and for agents with `search_pages`.
- `too-close` is what the agent hears when two times of one start are less than 15 minutes apart.

## How to get to it (user POV)

- Ask an agent for something regular, then choose the name in the line.
- Open an agent. Its routines stand above its threads on the right. Below 1024 pixels they are behind `Threads`.
- In the thread of a run, choose `Open routine`. It opens the panel, because the thread is beside it.
- Choose **Agents** and then **Routines** below **All agents**. The name of a routine opens its page, and so does `Open routine` in the inbox.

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
sql() { docker exec "$(docker ps -qf "name=$(basename "$PWD").*-db-1")" psql -U postgres -d runhall_test_verify -c "$1"; }
due() { sql "UPDATE routine SET next_at = now() - interval '$2' WHERE name = '$1' AND state = 'on'"; } # name, how long ago
FLAG='Look at the projects. Calls: [{"name":"flag_result","input":{"line":"Two projects moved this week"}}]'
```

- **Create.** Run `new_routine mira "Quiet projects" "$FLAG" "$(in_minutes 2)"` and `app as mira click "getByRole('link', { name: 'Quiet projects', exact: true })"`. The panel has the instruction, `Every day at` with the time, `Vienna time`, `Everyone with access to Cleo` and `No runs yet`. After `app as mira reload` it is still open.
- **By itself.** Run `app as ana goto "$AGENT"` and wait for the time. Within ten seconds and the length of the run, the thread `Quiet projects` stands in Ana’s list with a clock. Open it. `app see ana "Started by itself"` finds how it began, and `Open routine` opens the panel. `Two projects moved this week` is in Mira’s inbox and not in Ana’s.
- **Pause.** Run `new_routine mira "Contacts" "Look at the contacts." "$(in_minutes 2)"`. As Ana run `app as ana click "getByRole('region', { name: 'Routines' }).getByRole('switch', { name: 'Contacts' })"`. The row says `Paused · Every day at` with the time. Wait until the time has passed and switch it on. The panel says `Next run tomorrow` with the time and `No runs yet`, also a minute later.
- **Quiet.** Open `Contacts` and choose `Run now`. `Last runs` has it with `Working` and then `Done`, and the list of threads does not. Choose the run and write a message. Then it is in the list.
- **Question of a task.** Create a routine whose instruction ends with `Calls: [{"name":"delegate","input":{"tasks":[{"title":"Figures","task":"Task now.\nCalls: [{\"name\":\"ask_person\",\"input\":{\"questions\":[{\"question\":\"Which month?\",\"choices\":[\"May\",\"June\"]}]}}]"}]}}]` and choose `Run now`. `Last runs` says `Waits for you`, and `Waits for a person` for Ana. The thread of the run comes into the list with `Waiting`, also for Ana, and Mira’s inbox has the question.
- **Too close.** Create one for Mondays at `09:00` and `09:10`. The answer of the tool says `Leave at least 15 minutes between two starts`, and there is no new routine.
- **Comes back.** Open Cleo as Mira and run the lines below. The line above the thread says `Cleo comes back today` with the time. `Look again` in it opens the panel with `Once, on` and the day, and `The thread where someone asked for it`. As Ana, open the same thread. Within ten seconds after the time and the length of the run, both see one answer below `Came back by itself`, and the line is gone. The panel says `Finished` without a switch, and a minute later there is still one answer.

```sh
come_back() { # person, minutes from now, more input of save_routine as JSON
  app as "$1" goto "$AGENT"
  tell "$1" "Please. Calls: $(node -p 'JSON.stringify([{ name: "save_routine", input: { name: "Look again", instruction: "Look at the projects.", when: [{ on: "once", at: new Date(Date.now() + process.argv[1] * 60000).toISOString().slice(0, 16), timeZone: "UTC" }], ...JSON.parse(process.argv[2]) } }])' "$2" "$3")"
  app see "$1" "Cleo comes back"
}
come_back mira 2 '{}'
```

- **Comes back to one person.** As Ana, choose `Only me` before a message to Cleo that saves a routine for the next minute, with the instruction `Calls: [{"name":"ask_person","input":{"questions":[{"question":"Which month?","choices":[]}]}}]`. Leave the window as it is. Within ten seconds after the time, the line goes and the question is there without a reload. Mira sees nothing of it.
- **Two people.** Set the time zone of Ana to another one than that of Mira. As Mira, tell Cleo in a shared thread to come back tomorrow. As Ana, tell it there to change the instruction of that routine, with its ID. The owners of the thread stay as they were. Then tell it as Ana to start a thread that adds a routine without a time zone. The panel of that routine has the time zone of Ana, and she owns the thread.
- **Someone asks in between.** As Ana, tell Cleo in a shared thread `Then: [{"name":"change_sales_settings","input":{"change":{"what":"addStage","name":"Trial"}}}]` and on the next line `Calls: [{"name":"delegate","input":{"tasks":[{"title":"Look","task":"Task 1. Wait 20000"}]}}]`. Once it says that it handed over the work, ask as Mira `What day is it? Continue.` When the task is done, a card asks for the stage. Allow it as Mira. The answer says that Ana is neither owner nor admin, and Sales has no new stage.
- **When something happens.** Run the lines below as Mira. The panel of `Won deals` says `When a deal is won`. As Ana, mark two deals as won, one after the other. Within ten seconds there are two runs, each with its deal. Then tell Cleo as Mira to add a routine whose instruction changes a deal, start it with **Run now**, and see that `Won deals` has no third run.

```sh
on_event() { # person, name, instruction, start as JSON
  app as "$1" goto "$AGENT"
  tell "$1" "Please. Calls: $(node -p 'JSON.stringify([{ name: "save_routine", input: { name: process.argv[1], instruction: process.argv[2], when: [JSON.parse(process.argv[3])], answersIn: "new_threads" } }])' "$2" "$3" "$4")"
  app see "$1" "Created routine"
}
on_event mira "Won deals" "$FLAG" '{"on":"event","event":"deal_won"}'
```

- **When something is new.** Connect the server Mail to Cleo as in [Connections](connections.md), with the path `/mail/key` and `box-mira` as the key, and choose **read**. `$MODELS` is the address of the scripted models without `/v1`. Run `mailbox 1` and then `watch_mail`. The panel says `When Mail · read shows something new, every 15 minutes`. Run `look`, wait ten seconds, and there is still no run. Run `mailbox 2` and `look` again. One run says `1 thing is new`, for Mira and for Ana. Disconnect the account and run `look`: the inbox of Mira says `Cannot look for what is new`.

```sh
mailbox() { # how many emails it has, the newest first
  curl -s -X PUT "$MODELS/mail/box/box-mira" -d "$(node -p 'JSON.stringify(Array.from({ length: Number(process.argv[1]) }, (_, i) => ({ id: "mail-" + (i + 1), from: "Ada", subject: "Invoice " + (i + 1) })).reverse())' "$1")"
}
watch_mail() {
  local server tool
  server=$(sql "COPY (SELECT id FROM mcp_server WHERE name = 'Mail') TO STDOUT")
  tool=$(node -e 'import("./apps/api/src/modules/connections/connected-tools.rules.ts").then((it) => console.log(it.aliasOf(process.argv[1], "read")))' "$server")
  on_event mira "New emails" "$FLAG" '{"on":"change","tool":"'"$tool"'","input":{"subject":""},"every":15}'
}
look() { sql "UPDATE routine_watch SET next_at = now()"; }
```

- **What it looks at, in the form.** With the mailbox above, choose `New routine`, Cleo and `When a tool shows something new`. Only `Mail · read` is offered, and `Mail · send` is not. Without a subject the form says `Fill in Subject`. With one, `Save` takes some seconds, because Runhall looks twice, and then its page says how often it looks and what it asks. `How often` goes up to `Every day`. A second start with the same tool and the same subject says `Two of its starts look at the same thing. Take one out.` An agent without a connected tool says so in the form.
- **Something it names is gone.** Run `on_event mira "Bugs" "$FLAG" '{"on":"event","event":"issue_labeled","only":{"label":"Bug"}}'` with a label of that name, and delete the label. The panel says `Paused` and that the label Bug was deleted, and the inbox has one line.
- **Settles itself.** Run `come_back mira 2 '{"instruction":"Calls: [{\"name\":\"organize_thread\",\"input\":{\"action\":\"settle\"}}]"}'` and wait. The thread is among the settled ones after the answer.
- **Cancel.** Run `come_back mira 2 '{}'` and choose `Cancel` as Ana. The line goes for both. Wait until the time has passed. Nothing new is in the thread, and the panel says `Finished`.
- **A number of runs.** Run `come_back mira 2 '{"runs":2,"when":[{"on":"time","days":{"week":["monday"]},"times":{"at":["09:00"]},"timeZone":"UTC"}],"answersIn":"this_thread"}'`. The panel says `2 runs left`. `Run now` answers in the thread and leaves the number.
- **Form.** On the page of routines choose `New routine`. `Save` with nothing written says at each field what is missing. Choose Cleo, write a name and an instruction, and choose days and a time. The sentence says when it runs and `First run` with the day. A second time ten minutes later says `Leave at least 15 minutes between two starts`. Choose `When something happens`, an event and a filter. Under `More` choose Ana below `Who hears about it`, after choosing everyone who can use Cleo. `Save` opens its page. Choose `Run now` with an instruction that flags a result: it is in both inboxes.
- **A list that did not load.** `pnpm run test:e2e routine-form.spec.ts` refuses the computers and the people of the form. Each says so under `More`, with `Try again`.
- **Leave the form.** Write something and press Escape. It asks first. Stay, and everything is there. Without anything written it closes at once.
- **Suggest.** Run `suggest mira "Quiet deals"` below. The card stands below the answer, and the message box is free. As Ana open **Routines**: it is under `Suggested`, and `Scheduled` does not have it. Choose `Dismiss` there. Mira’s card says `Dismissed by Ana` without a reload. Run it again: there is no card, and the tool says that it was dismissed.
- **Add one.** Suggest another one. As Ana open it with `Add…` from the page, change the name and choose `Add`. It is under `Scheduled`, and Mira’s card says `Added by Ana` with `Open routine`. Suggest one more, and choose `Add` in both windows at once: one of them reads that someone else added it, and there is one routine. Open the form of another one in two windows, change the instruction in both and choose `Add` in each: the second keeps its text, says that you added it already and has `Open the routine`. When the routine is in Trash by then, it has `Open Trash`.
- **A suggestion for one person.** Choose `Only me` before the message. The card says `Only me`, and Ana’s page does not have it.
- **A time that passed.** Suggest one with `[{"on":"once","at":"…"}]` for the next minute and wait. The card says so and has no `Add`. `Edit` opens the form. That of a suggestion never has `Create in chat`.

```sh
suggest() { # person, name
  app as "$1" goto "$AGENT"
  tell "$1" "Please. Calls: $(node -p 'JSON.stringify([{ name: "suggest_routine", input: { name: process.argv[1], instruction: "Look at the deals.", when: [{ on: "time", days: { week: ["friday"] }, times: { at: ["16:00"] }, timeZone: "Europe/Vienna" }] } }])' "$2")"
}
```

- **Examples.** Choose `New routine`, write a name, then `Example` and `Morning brief`. The form is filled in and says that Cleo has no working tools for a calendar and a mail account. Change the name, look at another example and at `Blank`, and come back: each has what you wrote.
- **From a thread or an issue.** Choose `Make this a routine` in the menu of a thread: the message box has the request and nothing was sent. Choose `Repeat…` in the menu of an issue: the form names the issue by its number, such as #12, and starts on Mondays at 09:00.
- **Two edit at once.** Open `Edit` of one routine as Mira and as Ana. Save another name as Mira. Ana changes the instruction and saves. It says that the routine changed, and her words are still there. Choose `Save over it`: the routine has the name of Mira and the instruction of Ana. Do it again, and let Ana also change the name and change it back before Mira saves. The field then shows the name of Mira, and `Save over it` leaves it.
- **A choice that goes away.** Write a routine for an agent and delete that agent as someone else. The field of the agent says so and is empty, and `Save` sends nothing until another one is chosen. Clear the day of a start that comes `Once`: the form stays with everything in it.
- **Create in chat.** Write a name and an instruction and choose `Create in chat`. The message box of the agent has both. Nothing is saved until it is sent.
- **Change.** Choose `Change in chat` in `Edit`. The message box begins with `Change your routine “Contacts”:`. With the ID behind `routine=` in the address, tell Cleo `Calls: [{"name":"save_routine","input":{"routineId":"<ID>","name":"Contacts without email"}}]`. The line says `Updated routine`, and the panel and the list have the new name.
- **Only me.** Choose `Only me` before the first message to Cleo and create one. The panel says who can use it, and Ana’s list does not have it. With its ID, tell Cleo `Calls: [{"name":"save_routine","input":{"routineId":"<ID>","who":"everyone"}}]`. There is no line `Updated routine`, and Ana’s list still does not have it.
- **Delete and restore.** Choose `Move to Trash` in the panel and confirm. The panel closes, and the row is gone for Ana within five seconds. The question says that a run which is working stops, unless someone wrote in it, and that it stays in Trash for 30 days. As Ana open **Routines**, choose `Trash` and `Restore`. The routine stands under `Paused` for both, with its runs. Delete one for Only me as Mira. Ana’s Trash does not have it.
- **Trash and events.** Do **Something it names is gone** again, but move the routine to Trash before you delete the label. After `Restore` the panel says `Paused` and that the label Bug was deleted. Win a deal while a routine for won deals is in Trash, restore it and switch it on: only the next deal starts it.
- **After 30 days.** Delete one and run `sql "UPDATE routine SET trashed_at = now() - interval '31 days' WHERE name = '<name>'"`. Trash does not have it any more.
- **Links.** With the IDs of one for everyone and one for Only me, write `<routine:ID>` for both into a page, an issue, a comment and a message. Mira reads both names, and Ana one name and `A routine you cannot open`. In the chat the name opens the panel. Rename it with **Change**, and the texts have the new name.
- **Search.** Open the search as Ana and type a word of the instruction. The group `Routines` has the one for everyone, with the word marked, and not the one for Only me.
- **A real model.** Connect one as in [Models](models.md), and write “Every Friday at 4, summarize my projects”, then “make it 5”. There is one routine, first with 16:00 and then with 17:00. In another thread ask “Which of our issues are overdue? I look at that every morning.” The answer comes with a card, and there is no new routine.
- **Expired.** Give `delegate` the rule Ask in **Tools**. Create a routine whose instruction ends with a call of `delegate` as in **Question of a task**, and choose `Run now`. Open the run as Ana, and choose `Run now` again as Mira. Ana’s card says `Expired` and has no `Allow once`. Mira’s inbox has one card, the new one. As Ana choose `Allow in this routine` on the old card, then `Run now` as Mira. That run ends with `Done` and has no card.
- **An email.** Connect the mail server of the scripted models to Cleo as in [Connections](connections.md), and create a routine. Its instruction has to be `Use mail send.`, which `teammate` would follow in the chat too, so change it with `sql "UPDATE routine SET instruction = 'Use mail send.' WHERE name = '<name>'"`. `Allow in this routine` on the first card sends it. `due "<name>" "1 minute"` begins the next run, which sends another without a card.
- **Missed and late.** The clock looks at the database, so a time can be moved there. `due "Contacts" "13 hours"` brings `Missed` with `Runhall was off` within ten seconds, and one line in Mira’s inbox. `due "Contacts" "3 hours"` brings a run that says `Started late`. Choose a time of day for the routine that is not within the last 12 hours, or the later one counts.
- **Fails.** Remove the model of the agent in **Models**, and run `due` five times, each after the last run says `Failed`. The inbox has one line all the time. The sixth `due` pauses the routine, and the panel says `Paused after failures` with the reason once. Its runs say only `Failed`.
- **Own computer.** Connect a computer as in [Your devices](devices.md), and ask in an Only me thread on it for a routine. The panel names it under `Where it runs`. Run `app runner desk --sleep`, wait a minute and choose `Run now`. The run says `Waits for a computer`, and Ana sees neither the routine nor the run. After `--wake` it ends with `Done`.
- **Page.** Create `Figures` with `$FLAG`, `Question` as in **Question of a task**, `Contacts`, and one for Only me. Open the page as Mira and as Ana with `app as mira goto "$BRAIN"`, **Agents** and **Routines**. Ana does not have the one for Only me. Switch `Contacts` off as Mira. Within five seconds it is under `Paused` for both, with `Paused by you` and `Paused by Mira Klein`. Choose `Run now` in the menu of `Question` as Mira. Her row says `Waits for you` and that of Ana `Waits for a person`.
- **Attention.** Run `due "Contacts" "13 hours"` after switching it on. The row stands under `Needs attention` for both with `Missed a run`, the number beside **Routines** is 1, and Mira’s inbox has it. Choose `Mark as read` in the menu as Ana. It goes for her alone. Open it as Mira from the inbox, and choose `Mark as read` in the banner. The inbox does not have it any more.
- **Two in one thread.** Create two routines with a question each and `"answersIn":"this_thread"` in one message, and choose `Run now` for both. The page of each says `1 request waits for you` with its own question, and `Open thread` leads to that one. It does not say that the request ends.
- **Paused stays paused.** Pause a routine that missed a run and choose `Run now` in its banner. It runs once and stays `Paused by you`. Only `Try again` switches one on.
- **Did not start.** Stop the worker and run `due "Contacts" "3 minutes"`. The row says `Did not start`. Start the worker again. A run begins, and the row is under `Scheduled`.
- **All its runs.** Open `Figures` from the page and choose `Run now`. The new run stands at the top with `by hand` and `Two projects moved this week`, and leads to its thread. Add old times as below. `Show older runs` brings the rest, and none of them has a link.

```sh
old_runs() { # name of the routine, how many
  sql "INSERT INTO routine_run (workspace_id, id, routine_id, due_at, started_by, outcome, ended_at) SELECT workspace_id, gen_random_uuid(), id, now() - day * interval '1 day', 'time', (ARRAY['{\"kind\":\"missed\",\"because\":\"off\"}', '{\"kind\":\"skipped\",\"reason\":null}', '{\"kind\":\"expired\"}', '{\"kind\":\"failed\",\"reason\":\"model_failed\"}'])[1 + day % 4]::jsonb, now() FROM routine, generate_series(1, $2) day WHERE name = '$1'"
}
old_runs "Figures" 30
```

- **Keyboard alone.** Fill in the form with Tab, Space, Enter and the arrows alone. On the page, use only Tab, Space, Enter and the arrows: switch a routine off, which keeps the focus on its switch in the other group, open it, choose `Run now`, open the run, go back and move the routine to Trash from the menu. After opening one, the focus is on its name.
- **Proof.** Run `app proof` for the line, the panel, the list, the page, one routine, a run and the inbox, on a desktop and after `app as mira resize 390 844`.

## Gotchas

- The clock is in the worker. `/api/health` at the address that `app up` prints says when it last looked. It looks ten seconds after it is done and the answer can be five seconds old, so only more than half a minute ago means that no worker runs.
- A run without a model pauses. Then it is in the list and says `Failed`, and the routine is in the inbox. When a newer run is `Done` already, the inbox has the thread instead.
- A new time passes without a run while the last run works, while a plan that is used up holds it back, and when its person can no longer use the agent. A run by time or by hand that waits or failed makes room.
- A line `once nothing else goes on here` only means that the time has passed. When it stays, look for work that is paused in the thread, and whether a worker runs.
- A thread where someone wrote stays as it is when the next run begins.
- `teammate` makes the calls in the instruction in each run. An instruction without calls says nothing.
