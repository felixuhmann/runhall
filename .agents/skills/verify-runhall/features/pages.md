# Pages

Every workspace has a home page and Markdown pages below it. Members write them, link them, choose who reads them, search them and bring them back from Trash. A private workspace has pages without the choice of readers.

## Sub-features

- `write` adds or edits a page and links it to others.
- `access` limits a page to selected people. The workspace owner can always read it.
- `conflict` keeps a draft when someone else saved first, and refuses a choice of readers that started from an older one.
- `as written` shows text whose formatting would freeze the browser without formatting it.
- `history` shows every earlier version, read-only.
- `trash` takes a page away for up to 30 days and restores it.
- `search` finds codes, words and word forms in what a person may read.

## How to get to it (user POV)

- Choose `Company brain` in the sidebar, then a page under `Pages`, or follow a link inside a page. `+` beside `Pages` adds one below the page that is open.
- `Share`, `Edit` and `…` are at the top of a page. `…` has `History` and `Move to Trash`.
- `Search pages` in `Company brain`, or Command or Control and K, finds pages. `Trash` is at the bottom of `Company brain`.
- On a narrow screen, the button at the top left opens the sidebar.

## Driving it with verify-app

Preconditions:

- Mira and Ana are signed in, as [Members](members.md) leaves them.

- **A team for two.** Run `create_workspace mira Team "Forma Pages"`, `BRAIN=$(workspace_of mira)`, `invite mira "$BRAIN" "$ANA"`, `app as ana goto "$(app link "$ANA" 3)"` and `app as ana click "getByRole('button', { name: 'Accept invitation' })"`. `app see ana "You are all caught up"` finds the inbox.
- **Write.** Run `app as mira goto "$BRAIN/brain"` and `app see mira "Start here"`. Then run `app as mira click "getByRole('link', { name: 'New page' })"`, `app as mira fill "getByLabel('Title')" "Salaries"`, `app as mira fill "getByLabel('Text')" "Tracked as BIL-42. We launched **equal pay**."` and `app as mira click "getByRole('button', { name: 'Save page' })"`. `app see mira "Everyone at Forma Pages"` finds who can read it. Then run `PAGE=$(app as mira --raw eval "location.pathname" | tr -d '"')`.
- **Link.** Run `app as mira goto "$BRAIN/brain"`, `app as mira click "getByRole('link', { name: 'Edit', exact: true })"`, `app as mira fill "getByLabel('Text')" "Start with "`, `app as mira click "getByRole('button', { name: 'Link a page' })"`, `app as mira click "getByRole('option', { name: 'Salaries' })"` and `app as mira click "getByRole('button', { name: 'Save page' })"`. Then run `app as ana goto "$BRAIN/brain"` and `app as ana click "getByRole('paragraph').getByRole('link', { name: 'Salaries' })"`. `app see ana "equal pay"` finds the page.
- **Restrict.** Run `app as mira goto "$PAGE"`, `app as mira click "getByRole('button', { name: 'Share' })"`, `app as mira check "getByRole('radio', { name: 'Selected people' })"` and `app as mira click "getByRole('button', { name: 'Save', exact: true })"`. `app see mira "Only Mira Klein"` finds the new readers.
- **It is gone for Ana.** Run `app as ana goto "$PAGE"`. `app see ana "This item is unavailable"` finds the refusal. After `find_page ana "BIL-42"`, `app see ana "No page mentions “BIL-42”."` finds the same for search. The page list and `app as ana goto "$PAGE/history/1"` show nothing of it either. The link on Home still shows the words Mira typed.
- **Give it back.** Run `app as mira click "getByRole('button', { name: 'Share' })"`, `app as mira check "getByRole('checkbox', { name: 'Ana Rivera' })"`, `app see mira "New readers can also open every earlier version"`, `app as mira click "getByRole('button', { name: 'Save', exact: true })"` and `app see mira "Ana Rivera and Mira Klein"`. After `app as ana goto "$BRAIN/brain"` and `find_page ana "launching"`, `app see ana "Tracked as BIL-42"` finds it once, with `launched` marked.
- **Conflict.** Run `app as ana goto "$PAGE/edit"` and `app as ana fill "getByLabel('Text')" "Draft by Ana"`. Then run `app as mira goto "$PAGE/edit"`, `app as mira fill "getByLabel('Text')" "Saved by Mira"`, `app as mira click "getByRole('button', { name: 'Save page' })"` and `app see mira "Saved by Mira"`. Run `app as ana click "getByRole('button', { name: 'Save page' })"`. `app see ana "Mira Klein saved version 2"` finds the warning, and her text is still in the form. Run `app as ana click "getByRole('button', { name: 'Save over version 2' })"`. `app see ana "Draft by Ana"` finds the saved page.
- **Access conflict.** Run `app as mira goto "$PAGE"`, `app as mira click "getByRole('button', { name: 'Share' })"` and `app as mira tab-new "$PAGE"`. In the new tab, run `app as mira click "getByRole('button', { name: 'Share' })"`, `app as mira uncheck "getByRole('checkbox', { name: 'Ana Rivera' })"`, `app as mira click "getByRole('button', { name: 'Save', exact: true })"` and `app see mira "Only Mira Klein"`. Go back with `app as mira tab-select 0`, then run `app as mira check "getByRole('radio', { name: 'Everyone at Forma Pages' })"` and `app as mira click "getByRole('button', { name: 'Save', exact: true })"`. `app see mira "Someone else changed who can read this page"` finds the refusal and the present readers. Run `app as mira click "getByRole('button', { name: 'Start again from the current access' })"`, `app as mira check "getByRole('checkbox', { name: 'Ana Rivera' })"` and `app as mira click "getByRole('button', { name: 'Save', exact: true })"`. `app see mira "Ana Rivera"` finds her. Close the second tab with `app as mira tab-close 1`.
- **History.** Run `app as mira goto "$PAGE/history/2"`. `app see mira "not the current one"` finds the marker above Mira’s text.
- **As written.** Run `app as mira goto "$BRAIN/brain"`, `app as mira click "getByRole('link', { name: 'New page' })"`, `app as mira fill "getByLabel('Title')" "Quotes"`, `app as mira fill "getByLabel('Text')" "$(printf '>%.0s' {1..5000}) x"` and `app as mira click "getByRole('button', { name: 'Save page' })"`. `app see mira "too complex to show"` finds the note above the text. The sidebar and `Edit` are still there.
- **Unsaved text.** Run `app as ana goto "$PAGE/edit"`, `app as ana fill "getByLabel('Text')" "Not saved"` and `app as ana click "getByRole('link', { name: 'Inbox' })"`. `app see ana "Leave without saving?"` finds the question. Run `app as ana click "getByRole('button', { name: 'Leave without saving' })"`.
- **Trash.** Run `app as ana goto "$PAGE"`, `choose ana "More actions" "Move to Trash"` and `confirm ana "Move to Trash"`. `app see ana "30 days left"` finds the page in Trash. After `app as mira goto "$PAGE"`, `app see mira "This item is unavailable"` finds the refusal. Run `app as ana click "getByRole('button', { name: 'Restore Salaries' })"` and `app as mira reload`. `app see mira "Draft by Ana"` finds the same page at the same address.
- **Proof.** Run `app proof mira pages/restored` and `app proof ana pages/trash`.

## Gotchas

- A new page starts with the readers of the page above it. Change them before saving.
- Admins cannot read a page they were not chosen for. The owner can.
- `Home` cannot be restricted or moved to Trash.
- Pages below a deleted or hidden page stay, at the top level of the list.
- Whoever can read a page can read every earlier version of it, whatever its access was then.
- Images show as links, because loading one would tell its host who reads the page.
- Someone removed and invited again needs to be chosen again on each restricted page.
