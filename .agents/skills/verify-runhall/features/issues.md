# Issues

An issue is one piece of work, such as `FOR-12`. Everyone in the workspace sees and changes every issue. It has a title, a text, a status, a priority, an assignee and a due day, and it shows what happened to it.

## Sub-features

- `create` adds an issue from a dialog. `Create another` keeps the dialog and its choices. `Open` in the notice keeps the list it was added in, if it is there.
- `views` are My issues, Active, Backlog and All, each with its count and grouped by status.
- `properties` apply at once, each alone. When someone else was faster, nothing is saved and the screen says who set what, or a notice does when the person went on to another issue.
- `text` saves by itself, as on a [page](pages.md). Unsaved words stay when someone else saves or moves the issue to Trash.
- `activity` lists every change with its author and time.
- `comments` stand between the changes, with replies one level deep. `@` mentions a teammate. Only the author changes or deletes one.
- `following` decides who hears of comments and closing in the [inbox](inbox.md). An assignment and a mention reach a person anyway.
- `sub-issues` stand below the text with how many are done. Each is an issue of its own and names its `Parent` in the properties.
- `relations` say what blocks an issue, what it blocks, what is related and what it duplicates. Both issues show each one.
- `marks` in the list are `2/3` for sub-issues and `Blocked` while an open issue blocks it.
- `neighbours` go to the previous and next issue of the list someone came from.
- `trash` saves the text, takes an issue away for up to 30 days and restores it.
- `prefix` changes the letters before all numbers. Links stay the same.
- `leaving` counts the open issues of whoever goes, then clears them there.

## How to get to it (user POV)

- Choose `Issues` in the sidebar, then a view. `Trash` is at the bottom.
- `New issue` is at the top. `+` beside a status adds one with that status.
- Choose a row to open an issue. The properties stand on its right, and on a narrow screen between the text and the activity.
- `Add sub-issue` stands below the text, and becomes `+` once there is one. `Parent` is the last property.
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
- **Write.** Run `app as mira fill "getByRole('textbox', { name: 'Text', exact: true })" "The total is wrong."` and `app as mira press ControlOrMeta+s`. `app see ana "The total is wrong."` finds it.
- **Mention.** Run `app as mira click "getByRole('textbox', { name: 'Comment', exact: true })"`, `app as mira type "Can you look, @an"` and `app see mira "$ANA"`. Then `app as mira press Enter`, `app as mira type "today?"` and `app as mira press ControlOrMeta+Enter`. `app see ana "today?"` finds it in the issue. The [inbox](inbox.md) of Ana has it only while she looks at something else.
- **Reply, change, delete.** Run `app as ana click "getByRole('button', { name: 'Reply', exact: true })"`, `app as ana type "Yes."` and `app as ana press ControlOrMeta+Enter`. Run `choose mira "Actions for your comment" Delete` and `confirm mira "Delete comment"`. `app see ana "Comment deleted"` finds the place, with her reply below it. `choose ana "Actions for your comment" Edit`, other words and `Save` show `Edited` to Mira.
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

- Changing a comment tells nobody, also when it mentions someone new. Whoever it named at first keeps their news, also when their name is taken out.
- After a lost answer, the same words make one comment and changed words make another one.
- Of two teammates with one name, the box writes both with their email, and the comment shows only the name.
- A comment that is not sent stays when the issue goes to Trash, with `Restore FOR-1` above it, as for unsaved words in the text.
- An address names an issue by its number alone. `Copy link` leaves out the view.
- `1 of 11` and the arrows go away when an issue leaves the view it was opened from.
- `Duplicate of…` closes the issue as Duplicate. Any other status removes the original.
- `Duplicates` has no `✕`. Remove it on the duplicate, by changing its status.
- `Duplicate of…` is refused when someone changed the status since the menu opened. The screen says who.
- A sub-issue someone is writing stays when its parent goes to Trash, with `Restore FOR-1` above it.
- An issue in Trash is in no list of relations and blocks nothing. Restoring it brings both back.
- A closed issue keeps an assignee who left. Reopening it clears them.
- An issue whose text cannot be saved does not go to Trash. When someone else moves it there, `Restore FOR-1` stands above the kept words, also when they were already in conflict. The conflict is back once the issue is.
- The question before `Remove` and `Leave workspace` cannot be confirmed while it counts, and offers `Try again` when that fails.
- Closing `New issue` with unsaved words asks first.
- The text has no toolbar, Ask AI or `/page`. Select words or type `/` to format it.
