# Pages

Every workspace has a home page and other Markdown pages. Members write them, link them, nest them, choose who reads them, search them and bring them back from Trash.

## Sub-features

- `write` adds a page, edits it in place and links it to others. Changes save by themselves.
- `nest` adds a page below another one, and orders and nests pages by dragging or with `Move to…`.
- `relations` ends a page with its parent page and the pages its text links to, and the [projects](projects.md) that link to it.
- `format` covers the toolbar, `/` for blocks, tables, callouts, find and replace, and the command list.
- `AI help` suggests how the text goes on and changes a selection as told.
- `access` limits a page to selected [roles](roles.md) and people. The workspace owner can always read it.
- `conflict` keeps unsaved text when someone else saved first, and refuses a choice of readers when someone else just made one.
- `as written` shows text whose formatting would freeze the browser without formatting it.
- `history` shows earlier versions, read-only, with who saved them. One person’s saves within ten minutes are one version. `Restore` adds an old version again as the newest, and asks again when someone saved a newer one meanwhile.
- `trash` takes a page away for up to 30 days and restores it.
- `search` finds codes, words, beginnings, typos and what was meant, also in German, in what a person may read.

## How to get to it (user POV)

- Choose `Company brain` in the sidebar, then a page under `Pages`, or follow a link inside a page. `+` beside `Pages` adds one at the top level and opens it. `+` on a row adds one below that page, and so does `/page` in the text. Drag a row to move it.
- A page is always open for writing. `Visibility` and `…` are at its top, with `Saved` beside them and the formatting bar below. `…` has the view options, `Visibility`, `History`, `Move to…` and `Move to Trash`. Both open the same menu.
- Select words for the small menu with `Ask AI`. Type `/` for blocks. Command or Control, Shift and P lists every command.
- `Search` in `Company brain`, or Command or Control and K, finds pages, [issues](issues.md), [projects](projects.md) and threads by their words and by what they say, the best match first. `Trash` is at the bottom of `Company brain`.
- On a narrow screen, the button at the top left opens the sidebar.

## Driving it with verify-app

Preconditions:

- Mira and Ana are signed in, as [Members](members.md) leaves them.

- **A team for two.** Run `create_workspace mira "Forma Pages"`, `BRAIN=$(workspace_of mira)`, `invite mira "$BRAIN" "$ANA"`, `app as ana goto "$(app link "$ANA" 3)"` and `app as ana click "getByRole('button', { name: 'Accept invitation' })"`. `app see ana "You are all caught up"` finds the inbox.
- **Write.** Run `app as mira goto "$BRAIN/brain"` and `app see mira "Start here"`. Then run `app as mira click "getByRole('button', { name: 'New page' })"`. The page is there at once, with its title selected. Run `app as mira fill "getByLabel('Title', { exact: true })" "Salaries"`, `app as mira fill "getByRole('textbox', { name: 'Text', exact: true })" "Tracked as BIL-42. We launched **equal pay**."` and `app as mira press ControlOrMeta+s`. `app see mira "Everyone at Forma Pages"` finds who can read it. Then run `PAGE=$(app as mira --raw eval "location.pathname" | tr -d '"')`.
- **Link.** Run `app as mira goto "$BRAIN/brain"`, `app as mira fill "getByRole('textbox', { name: 'Text', exact: true })" "Start with "`, `app as mira press ControlOrMeta+Shift+k`, `app as mira fill "getByPlaceholder('Find a page, or enter a web address…')" "Salaries"`, `app as mira press Enter` and `app as mira press ControlOrMeta+s`. Then run `app as ana goto "$BRAIN/brain"` and `app as ana click "getByRole('textbox', { name: 'Text', exact: true }).getByRole('link', { name: 'Salaries' })"`. `app see ana "equal pay"` finds the page.
- **Restrict.** Run `app as mira goto "$PAGE"`, `app as mira click "getByRole('button', { name: 'Visibility' })"`, `app as mira click "getByRole('combobox', { name: 'Who can read this page' })"` and `app as mira click "getByRole('option', { name: 'Selected roles and people' })"`. It applies at once. `app see mira "Only Mira Klein"` finds the new readers.
- **It is gone for Ana.** Run `app as ana goto "$PAGE"`. `app see ana "This item is unavailable"` finds the refusal. After `find_page ana "BIL-42"`, `app see ana "Nothing found for “BIL-42”."` finds the same for search. The page list and `app as ana goto "$PAGE/history/1"` show nothing of it either. The link on Home shows `A page you cannot open`.
- **Give it back.** Run `choose mira "More actions" "Visibility"` and `app as mira click "getByRole('option', { name: /Ana Rivera/ })"`. `app see mira "Ana Rivera and Mira Klein"` finds both. After `app as ana goto "$BRAIN/brain"` and `find_page ana "launching"`, `app see ana "Tracked as BIL-42"` finds it once, with `launched` marked.
- **Search by meaning.** Run `find_page mira` with `launc`, `lanched`, `"equal pay"`, `Does everyone earn the same?` and `Verdienen alle gleich viel?`. Each finds Salaries. A question finds it about a second after the last save, once the worker has read it. `qwxzv` finds nothing. As Ana, who cannot open the page while it is restricted, none of them finds it.
- **Conflict.** Open the page for both with `app as ana goto "$PAGE"` and `app as mira goto "$PAGE"`. Run `app as mira fill "getByRole('textbox', { name: 'Text', exact: true })" "Saved by Mira"` and `app as mira press ControlOrMeta+s`. Then run `app as ana fill "getByRole('textbox', { name: 'Text', exact: true })" "Draft by Ana"`. `app see ana "Mira Klein saved version 2"` finds the warning, and her text is still there. Run `app as ana click "getByRole('button', { name: 'Save over version 2' })"`. `app see ana "Draft by Ana"` finds the saved page.
- **Access conflict.** Run `app as mira goto "$PAGE"`, `app as mira click "getByRole('button', { name: 'Visibility' })"` and `app as mira tab-new "$PAGE"`. In the new tab, run `app as mira click "getByRole('button', { name: 'Visibility' })"`, `app as mira click "getByRole('option', { name: /Ana Rivera/ })"` and `app see mira "Only Mira Klein"`. Go back with `app as mira tab-select 0`, then run `app as mira click "getByRole('combobox', { name: 'Who can read this page' })"` and `app as mira click "getByRole('option', { name: 'Everyone at Forma Pages' })"`. `app see mira "Someone else just changed this"` finds the refusal, and the menu shows the present readers. Run `app as mira click "getByRole('option', { name: /Ana Rivera/ })"`. `app see mira "Ana Rivera and Mira Klein"` finds her. Close the second tab with `app as mira tab-close 1`.
- **History.** Run `app as mira goto "$PAGE/history/2"`. `app see mira "not the current one"` finds the marker above Mira’s text. Run `app as mira click "getByRole('button', { name: 'Restore' })"`. `app see mira "Version 2 is back as version"` finds the notice and the page has her text. The history has one version more, and the one before the restore is still in it.
- **Written by an agent.** Run `use_model scribe` and open an agent. `Write the report` makes a page and `Change it` changes it. The answer links it, and `Wrote 1 page` above the answer opens to `Wrote Report · Everyone at` the workspace and its link. A page for a role ends with `Shared with` and its name. The page shows the name and face of the agent at the top and in the history. `Open thread` stands there for those who can open the thread and for nobody else. `pnpm run test:e2e agent-pages.spec.ts` proves this too, with the change in an editor that is open.
- **As written.** The editor cannot produce such text, so it comes from pasting into a page that already shows Markdown, or from an agent. `pnpm run test:e2e pages.spec.ts -g "would break the browser"` proves that it shows without formatting, that the sidebar stays and that it can be repaired.
- **Nest.** Run `app as mira goto "$PAGE"`, `app as mira click "getByRole('textbox', { name: 'Text', exact: true })"`, `app as mira press ControlOrMeta+ArrowDown`, `app as mira type " /page"` and `app as mira press Enter`. An empty page opens. Run `app as mira fill "getByLabel('Title', { exact: true })" "Bonuses"` and `app as mira press ControlOrMeta+s`. It stands below Salaries in the list and ends with `Parent page`. The text of Salaries links to `Bonuses`, and so do its `Related pages`. Run `choose mira "More actions" "Move to…"` and `app as mira click "getByRole('option', { name: 'Top level' })"`. `app see mira "Bonuses is at the top level now."` finds the move. `pnpm run test:e2e pages.spec.ts -g "by dragging"` proves dragging.
- **Leaving.** On a page, write something and choose `Inbox` at once. Going back finds the text, because leaving saved it. `Leave without saving?` shows only when that save fails.
- **AI help.** With a default model chosen, stop typing after a few words. Grey text shows how it could go on, and Tab takes it. Select a sentence, press Command or Control and `.`, type an instruction and press Command or Control and Enter. The old and new words show before `Accept`. Without a model, Ask AI says who can choose one.
- **Trash.** Run `app as ana goto "$PAGE"`, `choose ana "More actions" "Move to Trash"` and `confirm ana "Move to Trash"`. `app see ana "30 days left"` finds the page in Trash. After `app as mira goto "$PAGE"`, `app see mira "This item is unavailable"` finds the refusal. Run `app as ana click "getByRole('button', { name: 'Restore Salaries' })"` and `app as mira reload`. `app see mira "Draft by Ana"` finds the same page at the same address.
- **Proof.** Run `app proof mira pages/restored` and `app proof ana pages/trash`.

## Gotchas

- The editor loads after the page. The text shows first, and the toolbar follows.
- A page added below another one starts with its readers. One at the top level is open to everyone. Moving a page changes no readers.
- A link made with `/page`, or without selected words, shows the current title of its page. It is stored as `<page:ID>`.
- Admins cannot read a page they were not chosen for. The owner can.
- `Home` cannot be restricted, moved or put in Trash. It has no `Visibility` and stays first in the list.
- Pages below a deleted or hidden page stay, at the top level of the list.
- Whoever can read a page can read every earlier version of it, whatever its access was then.
- Images show as links, because loading one would tell its host who reads the page.
- Someone removed and invited again needs to be chosen again on each restricted page.
