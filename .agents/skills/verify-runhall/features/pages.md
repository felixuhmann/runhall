# Pages

Every workspace has a home page and Markdown pages below it. Members write them, link them, choose who reads them, search them and bring them back from Trash. A private workspace has pages without the choice of readers.

## Sub-features

- `write` adds a page, edits it in place and links it to others. Changes save by themselves.
- `format` covers the toolbar, `/` for blocks, tables, callouts, find and replace, and the command list.
- `AI help` suggests how the text goes on and changes a selection as told.
- `access` limits a page to selected people. The workspace owner can always read it.
- `conflict` keeps unsaved text when someone else saved first, and refuses a choice of readers that started from an older one.
- `as written` shows text whose formatting would freeze the browser without formatting it.
- `history` shows earlier versions, read-only. One person’s saves within ten minutes are one version.
- `trash` takes a page away for up to 30 days and restores it.
- `search` finds codes, words and word forms in what a person may read.

## How to get to it (user POV)

- Choose `Company brain` in the sidebar, then a page under `Pages`, or follow a link inside a page. `+` beside `Pages` adds one below the page that is open.
- A page is always open for writing. `Share` and `…` are at its top, with `Saved` beside them. `…` has the view options, `History` and `Move to Trash`.
- Select words for the small menu with `Ask AI`. Type `/` for blocks. Command or Control, Shift and P lists every command.
- `Search pages` in `Company brain`, or Command or Control and K, finds pages. `Trash` is at the bottom of `Company brain`.
- On a narrow screen, the button at the top left opens the sidebar.

## Driving it with verify-app

Preconditions:

- Mira and Ana are signed in, as [Members](members.md) leaves them.

- **A team for two.** Run `create_workspace mira Team "Forma Pages"`, `BRAIN=$(workspace_of mira)`, `invite mira "$BRAIN" "$ANA"`, `app as ana goto "$(app link "$ANA" 3)"` and `app as ana click "getByRole('button', { name: 'Accept invitation' })"`. `app see ana "You are all caught up"` finds the inbox.
- **Write.** Run `app as mira goto "$BRAIN/brain"` and `app see mira "Start here"`. Then run `app as mira click "getByRole('link', { name: 'New page' })"`, `app as mira fill "getByLabel('Title')" "Salaries"`, `app as mira fill "getByLabel('Text')" "Tracked as BIL-42. We launched **equal pay**."` and `app as mira click "getByRole('button', { name: 'Save page' })"`. `app see mira "Everyone at Forma Pages"` finds who can read it. Then run `PAGE=$(app as mira --raw eval "location.pathname" | tr -d '"')`.
- **Link.** Run `app as mira goto "$BRAIN/brain"`, `app as mira fill "getByRole('textbox', { name: 'Text', exact: true })" "Start with "`, `app as mira press ControlOrMeta+Shift+k`, `app as mira fill "getByPlaceholder('Find a page, or enter a web address…')" "Salaries"`, `app as mira press Enter` and `app as mira press ControlOrMeta+s`. Then run `app as ana goto "$BRAIN/brain"` and `app as ana click "getByRole('textbox', { name: 'Text', exact: true }).getByRole('link', { name: 'Salaries' })"`. `app see ana "equal pay"` finds the page.
- **Restrict.** Run `app as mira goto "$PAGE"`, `app as mira click "getByRole('button', { name: 'Share' })"`, `app as mira check "getByRole('radio', { name: 'Selected people' })"` and `app as mira click "getByRole('button', { name: 'Save', exact: true })"`. `app see mira "Only Mira Klein"` finds the new readers.
- **It is gone for Ana.** Run `app as ana goto "$PAGE"`. `app see ana "This item is unavailable"` finds the refusal. After `find_page ana "BIL-42"`, `app see ana "No page mentions “BIL-42”."` finds the same for search. The page list and `app as ana goto "$PAGE/history/1"` show nothing of it either. The link on Home still shows the words Mira typed.
- **Give it back.** Run `app as mira click "getByRole('button', { name: 'Share' })"`, `app as mira check "getByRole('checkbox', { name: 'Ana Rivera' })"`, `app see mira "New readers can also open every earlier version"`, `app as mira click "getByRole('button', { name: 'Save', exact: true })"` and `app see mira "Ana Rivera and Mira Klein"`. After `app as ana goto "$BRAIN/brain"` and `find_page ana "launching"`, `app see ana "Tracked as BIL-42"` finds it once, with `launched` marked.
- **Conflict.** Open the page for both with `app as ana goto "$PAGE"` and `app as mira goto "$PAGE"`. Run `app as mira fill "getByRole('textbox', { name: 'Text', exact: true })" "Saved by Mira"` and `app as mira press ControlOrMeta+s`. Then run `app as ana fill "getByRole('textbox', { name: 'Text', exact: true })" "Draft by Ana"`. `app see ana "Mira Klein saved version 2"` finds the warning, and her text is still there. Run `app as ana click "getByRole('button', { name: 'Save over version 2' })"`. `app see ana "Draft by Ana"` finds the saved page.
- **Access conflict.** Run `app as mira goto "$PAGE"`, `app as mira click "getByRole('button', { name: 'Share' })"` and `app as mira tab-new "$PAGE"`. In the new tab, run `app as mira click "getByRole('button', { name: 'Share' })"`, `app as mira uncheck "getByRole('checkbox', { name: 'Ana Rivera' })"`, `app as mira click "getByRole('button', { name: 'Save', exact: true })"` and `app see mira "Only Mira Klein"`. Go back with `app as mira tab-select 0`, then run `app as mira check "getByRole('radio', { name: 'Everyone at Forma Pages' })"` and `app as mira click "getByRole('button', { name: 'Save', exact: true })"`. `app see mira "Someone else changed who can read this page"` finds the refusal and the present readers. Run `app as mira click "getByRole('button', { name: 'Start again from the current access' })"`, `app as mira check "getByRole('checkbox', { name: 'Ana Rivera' })"` and `app as mira click "getByRole('button', { name: 'Save', exact: true })"`. `app see mira "Ana Rivera"` finds her. Close the second tab with `app as mira tab-close 1`.
- **History.** Run `app as mira goto "$PAGE/history/2"`. `app see mira "not the current one"` finds the marker above Mira’s text.
- **As written.** Run `app as mira goto "$BRAIN/brain"`, `app as mira click "getByRole('link', { name: 'New page' })"`, `app as mira fill "getByLabel('Title')" "Quotes"`, `app as mira fill "getByLabel('Text')" "$(printf '>%.0s' {1..5000}) x"` and `app as mira click "getByRole('button', { name: 'Save page' })"`. `app see mira "too complex to show"` finds the note above the text. The sidebar is still there, and the text can be repaired as Markdown.
- **Leaving.** On a page, write something and choose `Inbox` at once. Going back finds the text, because leaving saved it. A new page waits for `Save page`, so run `app as ana goto "$BRAIN/brain/new"`, `app as ana fill "getByRole('textbox', { name: 'Text', exact: true })" "Not saved"` and `app as ana click "getByRole('link', { name: 'Inbox' })"`. `app see ana "Leave without saving?"` finds the question. Run `app as ana click "getByRole('button', { name: 'Leave without saving' })"`.
- **AI help.** With a model chosen for Ask, stop typing after a few words. Grey text shows how it could go on, and Tab takes it. Select a sentence, press Command or Control and `.`, type an instruction and press Command or Control and Enter. The old and new words show before `Accept`. Without a model, Ask AI says who can choose one.
- **Trash.** Run `app as ana goto "$PAGE"`, `choose ana "More actions" "Move to Trash"` and `confirm ana "Move to Trash"`. `app see ana "30 days left"` finds the page in Trash. After `app as mira goto "$PAGE"`, `app see mira "This item is unavailable"` finds the refusal. Run `app as ana click "getByRole('button', { name: 'Restore Salaries' })"` and `app as mira reload`. `app see mira "Draft by Ana"` finds the same page at the same address.
- **Proof.** Run `app proof mira pages/restored` and `app proof ana pages/trash`.

## Gotchas

- The editor loads after the page. The text shows first, and the toolbar follows.
- A new page starts with the readers of the page above it. Change them before saving.
- Admins cannot read a page they were not chosen for. The owner can.
- `Home` cannot be restricted or moved to Trash.
- Pages below a deleted or hidden page stay, at the top level of the list.
- Whoever can read a page can read every earlier version of it, whatever its access was then.
- Images show as links, because loading one would tell its host who reads the page.
- Someone removed and invited again needs to be chosen again on each restricted page.
