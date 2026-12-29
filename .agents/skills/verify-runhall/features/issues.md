# Issues

An issue is one piece of work, such as `FOR-12`. Everyone in the workspace sees and changes every issue. It has a title, a text, a status, a priority, an assignee, an agent, a due day and labels, and it shows what happened to it.

## Sub-features

- `create` adds an issue from a dialog. `Create another` keeps the dialog and its choices. `Open` in the notice keeps the list it was added in, if it is there.
- `views` are My issues, Active, Backlog and All, each with its count.
- `shown` is a list or a board, filtered, grouped by status, priority, assignee, agent, project, customer, label or due day and ordered by priority, by hand, by the newest or by the due day. The address keeps all of it.
- `saved views` keep what is shown under a name, for everyone. Changes to an open one stay with whoever makes them until `Update view`.
- `labels` are the same for the whole workspace. Anyone creates, renames and deletes them.
- `move` drags a row or a card to another group, and with the order By hand to a place in it. The menu of the issue does the same.
- `several` changes all selected issues at once. Only those that someone else was faster with stay selected, and a notice names what happened to each.
- `keys` are `C` `J` `K` `X` `S` `P` `Shift+P` `Shift+D` `Shift+C` `A` `L` `I` `F` `V` and Escape in a list, and `C` `J` `K` `S` `P` `Shift+P` `Shift+D` `Shift+C` `A` `L` `I` on an issue. `Shift+P` chooses the [project](projects.md), `Shift+D` the deal and `Shift+C` the customer.
- `customer` is that of the project, then of the deal, or a [company](sales.md) that somebody set on the issue when neither gives one.
- `deal` makes an issue a follow-up, as in [Sales](sales.md). The page of the issue shows the contacts of the deal.
- `properties` apply at once, each alone. When someone else was faster, nothing is saved and the screen says who set what, or a notice does when the person went on to another issue.
- `text` saves by itself, as on a [page](pages.md). Unsaved words stay when someone else saves or moves the issue to Trash.
- `activity` lists every change with its author and time.
- `comments` stand between the changes, with replies one level deep. `@` mentions a teammate, or an agent that then works on it. Only the author changes or deletes one.
- `following` decides who hears of comments and closing in the [inbox](inbox.md). An assignment and a mention reach a person anyway.
- `sub-issues` stand below the text with how many are done. Each is an issue of its own and names its `Parent` in the properties.
- `relations` say what blocks an issue, what it blocks, what is related and what it duplicates. Both issues show each one.
- `marks` on a row and a card are `2/3` for sub-issues and `Blocked` while an open issue blocks it.
- `neighbours` go to the previous and next issue of the list someone came from.
- `trash` saves the text, takes an issue away for up to 30 days and restores it.
- `links` to an issue show its status, number and title as they are now, on pages, in issues and in answers.
- `search` puts `FOR-1` first and finds issues by their words and by what they and their comments say.
- `delegate` chooses an agent, which starts at once. The assignee stays. `Threads` below the properties lists where agents work on the issue, for those who can open them.
- `agents` find, read, create, split, relate and change issues and comment on them, and sign with their own name.
- `prefix` changes the letters before all numbers. Links stay the same.
- `leaving` counts the open issues of whoever goes, then clears them there.

## How to get to it (user POV)

- Choose `Issues` in the sidebar, then a view. `Trash` is at the bottom.
- `New issue` is at the top. `+` beside a group adds one with its value.
- `Filter`, `Group`, `Order` and `List` or `Board` stand above the issues. On a phone they are icons.
- `Save view` stands beside them, and `+` beside `Views` in the sidebar does the same. In a saved view `…` has `Save as new view`, `Rename view` and `Delete view`. `Update view` and `Reset` appear once something is changed.
- Point at an issue for its checkbox and its `…` menu. On a touch screen both always show.
- Choose a row to open an issue. The properties stand on its right, and on a narrow screen between the text and the activity.
- `Add sub-issue` stands below the text, and becomes `+` once there is one. `Parent` is the last property. A new one starts with the priority and the project of its parent, never with its agent or milestone.
- `Add relation` stands below the properties. `✕` beside an issue removes it from there.
- `Copy link` and `…` with `Move to Trash` are at the top of an issue.
- The box for a comment stands below the activity, `Follow` or `Following` above it on the right. `Reply` stands below a comment, `Edit` and `Delete` in the `…` beside your own.
- An admin changes `Issue prefix` in `Settings`, then `General`.

## Driving it with verify-app

Preconditions:

- Mira and Ana are signed in, as [Members](members.md) leaves them.

```sh
set_property() { # person, property, choice
  app as "$1" click "getByRole('button', { name: /^$2: / })"
  app as "$1" click "getByRole('menuitemradio', { name: '$3', exact: true })"
}
```

- **A team for two.** Run `create_workspace mira "Forma Issues"`, `WORK=$(workspace_of mira)` and `invite mira "$WORK" "$ANA"`. Open the newest link of `app link "$ANA" <n>` as Ana and choose `Accept invitation`.
- **Create.** Run `app as mira goto "$WORK/issues"`, `app as mira click "getByRole('button', { name: 'New issue', exact: true })"`, `app as mira fill "getByLabel('Title')" "Fix the invoice"` and `app as mira click "getByRole('button', { name: 'Create issue' })"`. `app see mira "FOR-1 created"` finds the notice, and the issue stands under `To do`.
- **Second view.** Run `app as ana goto "$WORK/issues/1"`. `app see ana "Mira Klein created this issue"` finds the activity.
- **Change.** Run `app as mira goto "$WORK/issues/1"` and `set_property mira Status "In progress"`. `app see ana "Mira Klein moved it from To do to In progress"` finds it within 5 seconds, without a reload.
- **Same property.** Open the menu as Ana with `app as ana click "getByRole('button', { name: /^Priority: / })"`. Run `set_property mira Priority High`, then `app as ana click "getByRole('menuitemradio', { name: 'Low', exact: true })"`. `app see ana "Mira Klein set priority to High. Your change was not saved."` finds the refusal, and the priority is High for both.
- **Label.** Run `app as mira click "getByRole('button', { name: /^Labels: / })"`, `app as mira fill "getByPlaceholder('Find or create a label…')" "Bug"` and `app as mira click "getByRole('option', { name: 'Create label “Bug”' })"`. `app see ana "Mira Klein added the label Bug"` finds it. Close the menu with `app as mira press Escape`.
- **Board.** Run `app as ana goto "$WORK/issues?view=all&group=status&layout=board&priority=high"`. `app see ana "Priority: High"` finds the filter. Run `app as ana reload`. The board still shows only FOR-1, in `In progress`.
- **Saved view.** Run `app as mira goto "$WORK/issues?priority=high&group=project"`, `app as mira click "getByRole('main').getByRole('button', { name: 'Save view' })"`, `app as mira fill "getByRole('dialog').getByLabel('Name')" "Urgent work"` and `app as mira click "getByRole('dialog').getByRole('button', { name: 'Save view' })"`. The address holds only `saved`. `app see ana "Urgent work"` finds it in the sidebar within 5 seconds. Run `app as ana click "getByRole('link', { name: 'Urgent work' })"` and `app as ana click "getByRole('button', { name: 'Remove filter Priority' })"`. `app see ana "Update view"` finds the button, and Mira still sees `Priority: High`. Run `app as ana click "getByRole('button', { name: 'Update view' })"`: the filter goes away for Mira within 5 seconds.
- **Two updates of a view.** Run `app as mira press v` and, as Ana, choose another `Group`. Then choose `Update view` as Mira and as Ana. `app see ana "Someone else changed this view since."` finds the refusal, and the changes of Ana stay until `Reset`.
- **Delete a view.** Run `choose mira "View actions" "Delete view"` and `confirm mira "Delete view"`. `app see ana "This view is unavailable"` finds it within 5 seconds, or `Someone deleted this view.` when Ana has changes.
- **Customer.** Add the company Northstar and a project with two issues. Run `app as ana goto "$WORK/issues?group=customer"`. Choose Northstar in `Customer` of the project as Mira: both issues stand below `Northstar` for Ana within 5 seconds, and their activity says nothing of it. Give an issue without a project another customer, then put it into the project: it has Northstar, and its activity names both. Out of the project it has its own one again. Remove the customer of the project: each of its issues can have its own.
- **Move.** Run `choose ana "Actions for FOR-1" "Status…"`, `app as ana fill "getByRole('combobox')" "In review"` and `app as ana press Enter`. `app see mira "Ana Rivera moved it from In progress to In review"` finds it. Drag the card back with `app as ana drag "getByRole('main').getByRole('listitem').filter({ hasText: 'FOR-1' })" "getByRole('region', { name: 'In progress' })"`.
- **Keys.** Run `app as ana press j`, `app as ana press x` and `app see ana "1 selected"`. Run `app as ana press Escape`, `app as ana press v` for the list and `app as ana press v` for the board.
- **Write.** Run `app as mira fill "getByRole('textbox', { name: 'Text', exact: true })" "The total is wrong."` and `app as mira press ControlOrMeta+s`. `app see ana "The total is wrong."` finds it.
- **Search.** Run `app as mira press ControlOrMeta+k` and `app as mira type "for-1"`. `app see mira "Fix the invoice"` finds the issue under `Issues`, above the pages. `total wrong` finds it by its text.
- **Link.** Create a page and paste the address of the issue into its text. `app see mira "FOR-1 Fix the invoice"` finds the link with the status before it. Change the status as Ana: the link follows within 5 seconds. The address of a page becomes a link with its title, in a page and in the text of an issue.
- **Agent.** With `use_model follows`, `tell mira 'Calls: [[{"name":"change_issue","input":{"issue":"FOR-1","status":"in_review"}}]]'`. Open `Changed 1 issue` and the line below it, then `Open Fix the invoice`. The activity names the agent and has `Open thread`. When the thread is Only me, Ana sees the name alone. Set `Change issues` to `Ask` in the `Tools` tab and send another change: the card has the value before and after. Change the same property as Ana, then allow it: nothing is saved, and the card says `Nothing was changed.` So does a card that adds a label when someone renames the label meanwhile and gives its old name to a new one.
- **Filter and labels of an agent.** With a label `Bug` in the workspace, `tell mira 'Calls: [[{"name":"change_issue","input":{"issue":"FOR-1","addLabels":["bug"]}}],[{"name":"find_issues","input":{"label":["Bug"],"assignee":["none"]}}]]'`. The steps say `labels No label → Bug` and `Looked through issues · No assignee, Bug`, with the number that the list shows for the same filter. The activity says that the agent added the label. A label that is not there is refused, and the answer names those there are. `create_label` with a `name` makes one.
- **Parent and relation of an agent.** With two issues, `tell mira 'Calls: [[{"name":"create_issue","input":{"title":"Write the letter","parent":"FOR-1"}},{"name":"change_issue","input":{"issue":"FOR-1","relation":{"side":"blocks","issue":"FOR-2","on":true}}}],[{"name":"change_issue","input":{"issue":"FOR-1","parent":"FOR-1"}}]]'`. FOR-1 shows the sub-issue and `Blocks`, and its activity names the agent. The last call changes nothing and says that FOR-1 is this issue itself. The sub-issue has the priority and the project of FOR-1, and no agent. With `Change issues` set to `Ask`, the card names the other issue. Rename that issue or put it in Trash, then allow the card: nothing is saved.
- **Mention.** Run `app as mira click "getByRole('textbox', { name: 'Comment', exact: true })"`, `app as mira type "Can you look, @an"` and `app see mira "$ANA"`. Then `app as mira press Enter`, `app as mira type "today?"` and `app as mira press ControlOrMeta+Enter`. `app see ana "today?"` finds it in the issue. The [inbox](inbox.md) of Ana has it only while she looks at something else.
- **Reply, change, delete.** Run `app as ana click "getByRole('button', { name: 'Reply', exact: true })"`, `app as ana type "Yes."` and `app as ana press ControlOrMeta+Enter`. Run `choose mira "Actions for your comment" Delete` and `confirm mira "Delete comment"`. `app see ana "Comment deleted"` finds the place, with her reply below it. `choose ana "Actions for your comment" Edit`, other words and `Save` show `Edited` to Mira.
- **Address in a comment.** Paste the address of an issue and of a page into the box. They stay as they are. After `Comment` both are links with their title. `Edit` shows the addresses again. Write `<issue:1>` in a comment twice, once as code, then choose `Edit`: only the other one becomes an address, and after `Save` the code still says `<issue:1>`.
- **Comment of an agent.** With `use_model follows`, `tell mira 'Calls: [[{"name":"comment_on_issue","input":{"issue":"FOR-1","text":"@Ana the total is right now."}}]]'`. The thread says `Commented on 1 issue`, and the line below it leads to the issue. The comment has the name of the agent and `Open thread`. Ana has it in her inbox. When the thread is Only me, she sees the comment without `Open thread`. With `Comment on issues` set to `Ask`, the card shows the issue and the words with the name.
- **Delegate.** Run `use_model issue-worker` and create a public agent Cleo with it. On an issue in `To do`, run `app as mira click "getByRole('button', { name: /^Agent: / })"`. The menu says that it starts right away. Run `app as mira click "getByRole('option', { name: 'Cleo' })"`. The status is `In progress` at once, the assignee stays, and `Threads` shows Cleo. `app see ana "The figures are ready."` finds the comment of Cleo, and the status is `In review`. As Ana, open Cleo under `Threads`: the message of Mira says `Work on FOR-1.`, and the bar above it leads back to the issue. Choosing Cleo again sends nothing. `Remove agent` leaves the thread where it is.
- **Private agent.** Choose a private agent of Mira for an issue that Ana looks at. She sees its name and its comment, and no `Threads`.
- **Mention of an agent.** Type `@cle` in the comment box, choose Cleo and send more words. The same thread has the whole comment as its next message, and the status stays. Delete the name before sending, and nothing starts. `Edit` with another `@` offers teammates only and starts nothing. With an agent without a model the words stay in the box and the screen says why.
- **Agent as a filter.** `Filter`, then `Agent`, and `Group`, then `Agent`, show the same issues and counts on the list and the board. A card cannot be dragged to another agent, and no key opens the menu of agents.
- **Search by a comment.** `total right` in Search finds the issue once, with the words of the comment below its title. After the comment is deleted it finds nothing.
- **Unsent words.** `pnpm run test:e2e comments.spec.ts` proves that they survive a lost answer, a deleted comment, Trash and leaving.
- **Sub-issue.** Run `app as mira goto "$WORK/issues/1"`, `app as mira click "getByRole('button', { name: 'Add sub-issue' })"`, `app as mira fill "getByRole('dialog').getByLabel('Title')" "Send the invoice again"` and `app as mira click "getByRole('button', { name: 'Create issue' })"`. `app see ana "0 of 1 done"` finds it in FOR-1.
- **Blocked.** Run `choose mira "Add relation" "Blocks…"`, `app as mira type "FOR-2"`, `app see mira "Send the invoice again"` and `app as mira press Enter`. After `app as ana goto "$WORK/issues"`, `app see ana "Blocked by FOR-1"` finds the mark. After `set_property mira Status Done` the mark is gone within 5 seconds, and FOR-2 still stands under `To do`. Run `set_property mira Status "In progress"` to bring it back.
- **Loop.** `pnpm run test:e2e issue-relations.spec.ts` proves that two people cannot put two issues below each other.
- **Prefix.** Run `app as mira goto "$WORK/settings"`, `app as mira fill "getByLabel('Issue prefix')" "FRM"` and `app as mira click "getByRole('button', { name: 'Save changes' })"`. After `app as ana goto "$WORK/issues/1"`, `app see ana "FRM-1"` finds the new number at the same address.
- **Trash.** Run `choose ana "More actions" "Move to Trash"` and `confirm ana "Move to Trash"`. After `app as mira goto "$WORK/issues/1"`, `app see mira "FRM-1 is in Trash"` finds it. Run `app as mira click "getByRole('button', { name: 'Restore FRM-1' })"`. `app see mira "The total is wrong."` finds the same issue.
- **Leaving.** Run `set_property mira Assignee "Ana Rivera"`, `app as mira goto "$WORK/settings/members"` and `choose mira "Actions for Ana Rivera" "Remove"`. `app see mira "Ana Rivera is assigned 1 open issue."` finds the question. Run `confirm mira "Remove member"` and `app as mira goto "$WORK/issues/1"`. `app see mira "Ana Rivera left the workspace, so this issue has no assignee"` finds the reason.
- **Outsider.** Run `app as ana goto "$WORK/issues/1"`. `app see ana "This item is unavailable"` finds the refusal.
- **Proof.** Run `app proof mira issues/left` and `app proof ana issues/outsider`.

## Gotchas

- An issue with two labels stands in both groups and counts once in `3 of 11`. With several labels it cannot be dragged to `No label`.
- An issue that leaves the list, such as by a filter, is no longer selected, also when it comes back.
- `In Active` in a saved view is what it began from. Remove it, or choose `Clear filters`, to see closed issues too.
- The number beside a view counts what it shows to you as it is saved, not with your changes. `Me` and `My issues` mean whoever looks.
- A new issue in a view starts with what its filters leave no choice about, and never with an agent. So a filter for Ana or Sam assigns nobody, also when Ana adds it.
- A deleted label leaves the filter of every saved view. A project in Trash stays there. The filter says so, and `✕` removes it.
- The Issues tab of a project has no saved views.
- A label that someone deletes goes from a new issue that is still being written.
- An assignee who leaves goes from it too, and a line in the dialog says so.
- With an order other than By hand, a drop inside the same group does nothing.
- A long list draws 100 issues and a column 50, and a column far to the right none until it comes near. Scroll or press `Show more` for the rest.
- Changing a comment tells nobody, also when it mentions someone new. Whoever it named at first keeps their news, also when their name is taken out.
- After a lost answer, the same words make one comment and changed words make another one.
- An agent that writes `@Ana` when two members are called that gets a refusal, and nothing is saved.
- Of two teammates with one name, the box writes both with their email, and the comment shows only the name. Two agents with one name and the same people have numbers, such as `@Robin (For everyone, 2)`.
- A comment that is not sent stays when the issue goes to Trash, with `Restore FOR-1` above it, as for unsaved words in the text.
- An address names an issue by its number alone. `Copy link` leaves out the view.
- `1 of 11` and the arrows go away when an issue leaves the view it was opened from.
- `Duplicate of…` closes the issue as Duplicate. Any other status removes the original, also by dragging the card or changing several.
- `Duplicates` has no `✕`. Remove it on the duplicate, by changing its status.
- If the status changes while you choose the original, the change is refused. The screen says who changed it.
- A sub-issue someone is writing stays when its parent goes to Trash, with `Restore FOR-1` above it.
- `C` on an issue adds an ordinary issue. Only `Add sub-issue` makes one below it.
- The marks count issues that a filter hides.
- In a window of 1024 pixels a row shows how many labels there are, and `Blocked` as a sign alone. In a narrower one it leaves out labels and the day. Point at a sign for its words.
- An issue in Trash is in no list of relations and blocks nothing. Restoring it brings both back.
- An issue in a project of a customer stays when it is dragged to another one, and a message says why, as `Shift+C` does.
- Grouped by due day, only `Today`, `Tomorrow` and `No day` take a card and have `+`. What is closed stands in `Closed`.
- `Customer` and `Deal` in the filter open a box to search. Its choices are options, not items of a menu.
- An issue whose project is in Trash shows no project. Restoring the project brings it back, unless someone chose another one meanwhile.
- A closed issue keeps an assignee who left. Reopening it clears them.
- An issue whose text cannot be saved does not go to Trash. When someone else moves it there, `Restore FOR-1` stands above the kept words, also when they were already in conflict. The conflict is back once the issue is.
- The question before `Remove` and `Leave workspace` cannot be confirmed while it counts, and offers `Try again` when that fails.
- Closing `New issue` with unsaved words asks first. Leaving asks once for the text, the comments and the dialog together.
- A link holds only the number, so in another workspace it names another issue.
- The text has no toolbar, Ask AI or `/page`. Select words or type `/` to format it.
