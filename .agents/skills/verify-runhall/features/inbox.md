# Inbox

Everyone sees in one place what waits for them in the threads they own: questions and approvals, the oldest first. Below stand news, which are results that an agent flagged, work that is paused and what happened on issues, deals and companies.

## Sub-features

- `waiting` lists open questions and approvals of the threads someone owns. A card of a task waits for the owners of the thread where a person asked.
- `one-by-one` opens the oldest entry first. After a decision a toast says how many are left and the next entry that is still open appears with its title focused.
- `teammate-first` keeps an entry open when a teammate decides it, and shows whose decision counted. Someone who was in the card keeps the focus there, and `Next` leads to the entry after it.
- `later` snoozes the thread where the person asked, for everyone in it. Someone who was only named and cannot open that thread has no `Later`. Its entries come back at the chosen time.
- `news` shows one row for each thread, the newest first. Opening the thread or `Mark as read` takes it away for that person alone. What came in after the list was shown stays. Settling the thread takes it away for all owners.
- `issues` are in the news of whoever is assigned or mentioned, and of followers for other comments and closing. Opening the issue or `Mark as read` takes them away for that person alone.
- `sales` puts comments, mentions, new owners and won or lost [deals and companies](sales.md) in the news by the same rules.
- `routines` has one row for each [routine](routines.md) of this person that missed a run, failed, was paused, did not start or works without some of its tools. `Open routine` leads to its page. `Mark as read` takes it away for that person alone, here and on the page of routines.
- `count` stands on the inbox in the sidebar and counts what waits, not news.
- `notifications` are off until `Notify me`. A new request then notifies once, without its content, while Runhall is open and nobody looks at the request in a window of that browser.

## How to get to it (user POV)

- The inbox is the first area in the sidebar and where a workspace opens. It leads straight to the first entry, and the panel lists `Waiting for you` and `News`.
- At the top right of an entry are `Later` and `Next`. `Open thread` below it leads to the card in its thread.
- On a phone the panel is behind `Toggle Sidebar`.
- The line about notifications is at the bottom of the panel.

## Driving it with verify-app

Preconditions:

- Mira owns the workspace at `$BRAIN`, Ana is a member and nothing waits for either. `use_model` from [Conversations](conversations.md) and `tell` from [Agents](agents.md) run in the same shell. Run `use_model teammate`. Create a public agent named Research and set `Hand work to agents` to `Ask` in its `Tools`. Keep its path in `AGENT`.

```sh
new_thread() { # person, message
  app as "$1" goto "$AGENT"
  app see "$1" "New message"
  tell "$1" "$2"
}
```

- **Three entries.** Run `new_thread mira 'Calls: [{"name":"ask_person","input":{"questions":[{"question":"Which month?","choices":["May","June"]}]}}]'` and `app see mira "Which month?"`. Do the same with `Which year?`. Then `new_thread mira 'Calls: [{"name":"delegate","input":{"tasks":[{"title":"Check","task":"Compare May with April."}]}}]'` and `app see mira "needs your permission"`. The inbox in the sidebar says 3. Ana’s has no number.
- **One after another.** Run `app as mira goto "$BRAIN/inbox"`. `app see mira "Which month?"` finds the oldest. Choose `June`. The toast says `Answered. 2 left.`, `Which year?` opens and the sidebar says 2. `app as mira --raw eval "document.activeElement.textContent"` prints that title.
- **Later.** Choose `Later` and `Tomorrow`. `Hand over a task` opens and the sidebar says 1. The thread stands under `Snoozed` beside Research. `Wake` there brings the entry back. `Later`, `Pick a time…` and a time one minute ahead brings it back by itself.
- **Two owners.** As Ana open the thread of the approval and choose `Actions for this thread`, `Assign to me`. Her inbox has the entry. Open it as Mira too, then choose `Allow once` as Ana. Within five seconds Mira’s entry says `Allowed once by Ana Rivera`, `Later` is gone and so is the number in both sidebars.
- **News.** Run `new_thread ana 'Calls: [{"name":"list_agents","input":{}}]'`, then open her inbox. As Mira open that thread and run `tell mira 'Calls: [{"name":"flag_result","input":{"line":"The report for May is ready."}}]'`. Ana’s `News` lists it, and the inbox in the sidebar has no number. `Mark as read` takes it away, also after `app as ana reload`. Mira flags another and Ana chooses `Open thread`, which does the same. A thread that pauses is in the news with its reason, which `pnpm run test:e2e inbox.spec.ts` proves.
- **News of an issue.** Ana looks at her inbox and does not follow `FOR-1` of [Issues](issues.md). Mira mentions her there as in **Mention**. `app see ana "Mira Klein mentioned you"` finds it, with the links and the formatting of the comment, a long one cut after a few lines until `Tab` reaches a link in it, the inbox in the sidebar has no number, and Mira’s inbox has nothing. `Open issue` takes it away, also in a second tab. Choose `Following` as Ana, so that it says `Follow`. Another comment of Mira is no news, another mention is.
- **Someone was faster.** `pnpm run test:e2e inbox.spec.ts` proves what happens when a teammate decides the next entry, when a reply comes late, when a result comes in after the list was shown and when someone loses access.
- **Nothing left.** `app see mira "You are all caught up"` finds the empty inbox.
- **It did not load.** `pnpm run test:e2e inbox.spec.ts` proves the error with `Try again`.
- **Proof.** Run `app proof` for a question, an approval, news, `Later`, an entry a teammate decided and the empty inbox, on a desktop and after `app as mira resize 390 844`, in light and dark. On the phone add the open panel.

## Gotchas

- News of a thread that is open in a visible window are read at once. Leave the thread before the agent flags something or pauses.
- The browser of this skill blocks notifications, so the panel says `Your browser blocks notifications from Runhall.` `pnpm run test:e2e inbox.spec.ts` proves them with a stand-in for the browser. To see a real one, open the app in your own browser.
- An inbox in the background learns about changes within five seconds.
- Only owners have an entry of a thread. The owner of the workspace has none for a thread that a teammate started.
