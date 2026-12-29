# Sales

Sales has the companies a team works with, the contacts who work there and the deals with them, from stage to stage. Everyone in the workspace sees and changes all of them, and so can every agent. An email address belongs to one contact and a domain to one company, so nobody is there twice.

## Sub-features

- `create` adds a company or a contact from a dialog. The address of a contact finds the company, or makes a new one.
- `known` opens the one that is there when someone adds its address or domain again, and says so. From Trash it offers to restore it.
- `lists` show every company and every contact, and those someone owns. Words and filters stand in the address of the page.
- `company` has a description, the relationship, owner, website, labels, contacts with a main one, links and the activity.
- `work` of a company is its projects and issues, each on a tab, and the first few of both on `Overview`. A new one starts with the company as its customer.
- `contact` has a role, company, owner, phone, link, email addresses and the activity.
- `do-not-contact` marks a contact in every list and takes away each link to mail and phone.
- `links` lead to pages and web addresses. A page names the companies it is linked to, and one that someone may not open is not there for them.
- `deals` stand on a board by stage or in a table, with filter, order and the sum of what is visible.
- `deal` has a description, stage, customer, value once and monthly, closing day, owner, source, who sent it, labels, contacts with a main one, links and the activity.
- `follow-ups` of a deal are its [issues](issues.md). The page of the deal lists them, the card and the row show the open one that is due first, and `No follow-up` marks a deal without one.
- `follow-up-list` has the open ones of all deals by due day, with the deals that have none at its end.
- `comments` on a company and a deal have replies and `@` for teammates and agents, as on issues. Followers get them in the [inbox](inbox.md).
- `logged` calls, meetings and emails have a day, contacts and a text. Whoever wrote one changes or deletes it.
- `mention-agent` starts or continues one thread of that agent for the deal or company. `Threads` on the page lists those that someone can open, and the bar of the thread leads back.
- `last-contact` is the day of the newest call, meeting or email, on all three and in the lists of companies and contacts.
- `one-activity` of a company has its own, that of its deals and the updates of its projects.
- `stages` and the currency are managed in Settings by the owner and admins. Deleting a stage asks where its deals go.
- `fields` of a team for deals, companies and contacts, as text, number, date or choice, are managed in Settings too. Everyone fills them in on the page. Tables show up to three, and filter and order have all.
- `won` closes a deal with its values, days, a new, existing or no project, and what happens to each open follow-up. `lost` asks for a reason. `Reopen` brings either back.
- `closed` deals are in no board, sum or `Follow-ups`. `Won deals`, `Lost deals`, the filter `State` and the page of the company have them.
- `renewals` lists won deals with a monthly value and an end, first those that end within 60 days, and starts one new deal for each.
- `reports` counts what was won and lost in a period and what is open, for everyone or one owner. Each number leads to its deals.
- `saved-views` of deals work as those of [issues](issues.md) and stand under `Views of deals`.
- `labels` are those of issues. The question before deleting one counts issues, companies and deals.
- `text-links` show the name of a company, a contact or a deal as it is now, on pages, in comments and in answers. Pasting the address of its page makes one.
- `search` finds companies, contacts and deals by their words, by what they mean and by what was written about them, and makes new ones.
- `import` brings in companies, contacts and deals from a CSV file. It shows first what is new, known and left out, and which column goes where.
- `undo-import` takes an import back for 30 days, except what somebody changed or used since, and lists that.
- `export` saves what a list shows as a CSV file, with all fields of the team.
- `merge` makes two companies or two contacts one. Where they differ, someone chooses. Old links lead to the one that stays.
- `trash` takes a company away with its contacts and deals for up to 30 days and brings back the same ones.
- `delete-now` deletes a contact for good, also from the history of the company.
- `leaving` counts the companies, contacts and deals of whoever goes, then clears their owner.
- `agents` find, read, create and change companies, contacts and deals, see the projects and open issues of a company, read, set, clear, filter and order the fields of the team by name, change stages, fields and the currency after someone allowed it, create labels, write comments, calls, meetings and emails, import a file of the thread, undo that and merge two customers after someone allowed it, and move companies, contacts, deals, issues, projects and objectives to Trash and back after someone allowed it.

## How to get to it (user POV)

- Choose `Sales` in the sidebar. It opens on `Deals`. `My deals`, `Follow-ups`, `My follow-ups`, `Renewals`, `Won deals`, `Lost deals`, `Companies`, `My companies`, `Contacts`, `My contacts` and `Reports` stand below, then `Views of deals`, and `Trash` is at the bottom.
- `New company` and `New contact` are at the top. `Add contact` on a company adds one who works there.
- `New deal` is above the deals, on the page of a company and as `+` in a column. `C` opens it too, `F` the filter, `J` and `K` move, and `V` changes between board and table.
- `What to do next` with a day and `Add` stands in `Follow-ups` on a deal. The checkbox of a line finishes it, and `1 finished` opens those. `Filter` above the deals has `Follow-up`, and `Order` too.
- `Lost` and `Won` are at the top of an open deal and in its `…`, and `Reopen` is there for a closed one. `Start renewal` and `Will not be renewed` stand beside a deal in `Renewals` and in the properties of a won one with an end.
- `New follow-up` is above `Follow-ups`, and `Add follow-up` beside each deal below them.
- `Comment`, `Call`, `Meeting` and `Email` stand above the box of the activity on a deal and on the `Overview` of a company. `Follow` is beside `Activity`.
- `Period` and `Owner` are at the top of `Reports`. `Other days…` in `Period` takes two days.
- `Save view` stands beside `Filter` above the deals, and `+` beside `Views of deals` does the same. `…` beside it has `Rename view` and `Delete view`.
- Fields, stages and the currency are in `Settings`, `Sales`. `Choices` in the `…` of a field opens the list of its choices, and `All fields` leads back.
- `Filter` and `Order` are above each list, and the box to find something for companies and contacts.
- The pencil changes the name, the description or role, and the website, phone and link. Relationship, owner, labels and the company of a contact open a menu.
- `…` beside a contact of a company has `Make main contact`. `…` beside an address has `Copy address`, `Edit address` and `Remove address`.
- `Overview`, `Deals`, `Projects`, `Issues` and `Contacts` are tabs under the name of a company. `+` beside `Deals`, `Projects` and `Open issues` adds one.
- `⌘K` finds all three. `New company`, `New contact` and `New deal` are there too.
- `Copy link` and `…` are at the top of each page. `…` has `Move to Trash`, `Merge with another company` or `Merge with another contact`, and for a contact also `Delete now`.
- `…` above each list has `Import from a CSV file` and `Export`. An empty list has the import too. `Imports of the last 30 days` on that page leads to each, with `Undo import`.

## Driving it with verify-app

Preconditions:

- Mira, Ana and Sam are signed in and share `$WORK`, as in [Issues](issues.md), whose `set_property` is used here too.

```sh
add_contact() { # person, name, address
  app as "$1" goto "$WORK/sales/contacts"
  app as "$1" click "getByRole('button', { name: 'New contact' }).first()"
  app as "$1" fill "getByLabel('Name')" "$2"
  app as "$1" fill "getByLabel('Email address')" "$3"
  app as "$1" click "getByRole('button', { name: 'Create contact' })"
}
```

- **One domain.** Run `add_contact mira "Ren Ito" ren@northstar.example` and `add_contact mira "Lea Brandt" lea@northstar.example`. As Ana, open `$WORK/sales/companies`, choose `New company`, fill `Name` with `Northstar Maps` and `Website` with `northstar.example`, and create it. `app see ana "Northstar already has this domain."` finds the notice above the first company, which has both contacts. Run `COMPANY=$(app as ana --raw eval "location.pathname" | tr -d '"')`. `add_contact ana "R. Ito" REN@northstar.example` opens Ren.
- **No company.** `add_contact mira "Kim Oak" kim@gmail.com` makes a contact with `No company`.
- **Properties.** Open `$COMPANY` as both. Run `set_property mira Relationship Customer` and `set_property mira Owner "Sam Stone"`. Choose `Make main contact` in `Actions for Ren Ito`. Ana sees each within 5 seconds.
- **Two at once.** Open `Owner` as Mira, choose another owner as Ana, then choose one as Mira: nothing is saved, and the screen says what Ana did.
- **Lists.** Run `app as ana goto "$WORK/sales/companies?relationship=customer"`. Fill `Find companies` with `north`. A reload shows the same. `Clear filters` keeps the words. `My companies` has those with Ana as the owner.
- **Work.** On `$COMPANY` choose `New project`, which has `Customer: Northstar`, and create `Northstar pilot`. In the tab `Issues` choose `New issue`: the dialog has the customer too. `app as ana goto "$COMPANY"` shows both. Give the issue the project `Northstar pilot`: it stays in the list. Give it a project without a customer: it stays too. The tables in the tabs `Projects` and `Deals` do not name the customer.
- **Do not contact.** Turn it on for Lea as Ana. The mark stands beside the name in the list and on the company, and no address is a link.
- **Links.** `Add link` on the company takes a page or a web address. The page has `Companies` with `Northstar` below its text.
- **A deal.** `app as mira goto "$COMPANY/deals"`, choose `New deal`, fill `Name` with `Customer portal` and create it. Open it with `Open` in the notice as both. Choose `Once: None`, fill `Once in EUR` with `24000` and press Enter. Ana sees `€24,000` within 5 seconds.
- **Two at one deal.** Open `Stage` as Ana, run `set_property mira Stage Proposal`, then choose `Negotiation` as Ana. She reads `Mira Klein moved it from Lead to Proposal. Your change was not saved.`, and the activity has one line about it.
- **Board and table.** Add two more deals with values. Run `app as ana goto "$WORK/sales/deals?owner=me&order=value"`, then the same with `&layout=table`. Both have the same deals and the same sum, which equals one added by hand. Drag a card to another column: only its stage changes.
- **A follow-up.** Open the deal as Mira and `$WORK/sales/deals` as Ana, where its card says `No follow-up`. Run `app as mira fill "getByLabel('What to do next')" "Send the contract"`, `app as mira fill "getByLabel('Due day')" 2027-01-08` and `app as mira press Enter`. `app see ana "Send the contract"` finds it on the card. `$WORK/issues?view=mine` of Mira has it with `Northstar · Customer portal`, and so has `My follow-ups` in Sales. Add one for the 14th: the card stays. Add one for the 7th: the card shows that. Finish all three from the page of an issue, the checkbox and a selection: the card says `No follow-up`.
- **By day.** Run `app as ana goto "$WORK/sales/follow-ups?view=all&group=due&order=due"`. A deal without one stands at the end. `Add follow-up` opens the dialog with the deal, its customer and Ana. On the `Board`, drag a card to `Tomorrow`: its day changes. A drop on `Later` does nothing.
- **Won.** Give `Customer portal` a description, a link, two follow-ups and €1,800 a month. Open it as Mira and Ana, and choose `Won` as both. As Mira, fill `Ends` with a day in 45 days, fill `Name` with `Northstar portal`, choose `Move to the project` for the second follow-up, and choose `Mark as won`. Then choose it as Ana: she reads `Mira Klein won it on …`, and nothing is saved. Had Ana only changed `Once` meanwhile, Mira would read who set what, keep what was typed and choose `Mark as won` again. `$WORK/projects` has one new project with the customer and Mira as lead. Its home page begins with the description, `Links` has the link, `Deals` has `Customer portal`, and `Issues` has the second follow-up. The first one is done. The deal is on no board, and Ana, who follows it, has `Mira Klein won it` in the inbox.
- **An existing project.** In the dialog choose `Existing`: the list has no project of another customer. One without a customer gets that of the deal.
- **Renewals.** `app as ana goto "$WORK/sales/renewals"` has the deal below `Ends within 60 days`. Choose `Start renewal` as Mira and Ana at once: there is one new deal, on the board, and both rows lead to it. `Will not be renewed` in `…` takes another one off the list, and `Undo` brings it back.
- **Lost.** Choose `Lost` on a deal with a follow-up, then `Mark as lost`: it says `Choose the reason.` With one it is saved, the follow-up is canceled, and `Lost deals` has the deal. `Reopen` puts it back on the board in the stage it had.
- **Reports.** Win a deal of €24,000 once and €1,800 a month and lose one as `Too expensive`. `app as ana goto "$WORK/sales/reports?period=year"` has `€24,000`, `€1,800` and `50 %`. Choose `2 closed deals`: the list has both. Go back and choose the number beside `Too expensive`: it has one. Start a renewal of the won one, set `Monthly` to `2000` and win it: `Won monthly` grows by €200 only. `Owner` with `No owner` counts only deals without one, also after a reload.
- **Export of a report.** On `Reports` choose `This year` and an owner, then `Export`. The file has both in its name, and the same numbers as the screen, one in each row.
- **A saved view of deals.** As Mira, choose `Closed` and `This year` in `Filter`, then `Save view`. Ana sees it under `Views of deals` within 5 seconds with the count of its deals. What Ana changes in it stays hers until `Update view`.
- **Two customers.** Give a follow-up of `Customer portal` a project of another company, with `Project`, by dragging on `$WORK/issues?group=project&layout=board` and with `Shift+P` for two issues. Each time a sentence names both, and only what fits is saved.
- **Trash of a deal.** Move the deal to Trash. Its follow-ups have `No deal` and `No customer` until it is restored.
- **Last contact.** Open the deal as Mira. Choose `Call`, fill `Day` with `2027-01-03`, keep Ren, write `They want the board first.` and choose `Log call`. `Last contact` says that day on the deal, on `$COMPANY`, on Ren and in both tables. Write a comment: it stays.
- **Mention on a deal.** As Ana, comment `Can you look, @Sam` with the menu. `app see sam "Ana Rivera mentioned you"` finds it in the inbox with `Open deal`, and Ana has nothing. Sam replies, and Ana gets that.
- **One activity.** `$COMPANY` shows the call and the comment, each with a link to `Customer portal`, and an update of `Northstar pilot`. Answering is only on the deal.
- **An agent on a deal.** With `use_model works` and a public agent Cleo, comment `@Cleo what is open?` on the deal as Mira. `Threads` below the properties has `Cleo`, for Ana too. Ana comments `@Cleo and what else?`: there is still one thread, with both comments. Its bar has `Customer portal`, which leads back. The page of a company does the same. A private agent of Mira shows no thread to Ana, only what it wrote.
- **Links in text.** Copy the address of the deal, the company and Ren with `Copy link` and paste each into a page. Each becomes a link with its name. Change the name of the deal as Ana: the page follows within 5 seconds. With Ren in Trash the link says `A contact that is gone`. An address in a comment becomes one when the comment is sent.
- **Search.** `⌘K` and `northstar` finds the company, Ren and the deal, each with its company. Words that stand only in the call find the deal, and so does what they mean once the worker has read them. `new deal` and Enter opens the dialog.
- **Own words.** Ana has no menu on the call of Mira. Mira changes its day and deletes it, and `Last contact` follows.
- **Delete a stage.** Give `Qualified` two deals. In `$WORK/settings/sales`, choose `Delete` in `Actions for Qualified`. The question says `Its 2 deals go to another stage.` Both are in the chosen one afterwards. Sam sees the stages there and cannot change them.
- **Fields.** In `$WORK/settings/sales`, choose `New field` as Mira, fill `Name` with `Type of work`, choose `Choice` in `Type`, and fill `Choices` with `Website` and `App` on two lines. Add `Hours` as `Number` too. On a deal, run `set_property ana "Type of work" App`, then choose `Hours: None`, fill `Hours` with `10` and press Enter. The activity says `Ana Rivera set Hours to 10`. Give another deal 9 hours. `Order` with `Hours` puts it first, in the table and on the board, whose cards show the hours then. `Hours…` in `Filter` with `From` 10 leaves one.
- **Two at one field.** Open `Hours` as Ana, set it as Mira, then save another number as Ana. She reads what Mira set, and hers is not saved.
- **Delete a field.** `Delete` in `Actions for Hours` says how many deals use it, and how many in Trash. Afterwards it is gone from the deals, the filter, the order and every saved view, and the activity says what each deal had.
- **Trash.** Move the company to Trash as Mira. The question says `2 contacts and 3 deals go along.` and that projects and issues stay. They do not show it until the company is restored. `app as ana goto "$WORK/sales/trash"` has all of them, and each says with which company it went. The address of the company offers `Restore Northstar`, which brings all back.
- **Delete now.** Choose `Delete now` in `…` of Lea. `Delete now` waits until her name is typed. Then she is in no list and not in Trash, and the activity of the company says `a deleted contact` where it named her.
- **Leaving.** Give Sam two companies, then remove Sam in `Teammates`. The question says `the owner of 2 companies`. Each has `No owner` afterwards, and its activity says why.
- **Another workspace.** As Ana, create a second workspace and open the company with its ID there: `This item is unavailable`, without its name.
- **Agent.** With `use_model follows`, `tell mira 'Calls: [[{"name":"create_customer","input":{"kind":"contact","name":"Ada Noor","emails":["ada@cobalt.example"]}}],[{"name":"find_customers","input":{"kind":"company","words":"cobalt"}}]]'`. Open `Searched once and created 1 contact`, then the line `Created the contact “Ada Noor” at the new company “Cobalt”.` and `Open Ada Noor`. A change has the shape `{"kind":"company","id":"<ID>","change":{"property":"relationship","to":"partner"}}` and goes to `change_customer`. The activity names the agent and has `Open thread`.
- **Deals of an agent.** `tell mira 'Calls: [[{"name":"create_deal","input":{"name":"Shop","customer":"<ID>","once":12000}}],[{"name":"find_deals","input":{"owner":["Mira Klein"],"order":"value"}}]]'`. The deal has `€12,000`. `change_deal` takes several properties at once, such as `{"id":"<ID>","stage":"Proposal","monthly":450}`. `{"name":"change_sales_settings","input":{"change":{"what":"addStage","name":"Contract"}}}` asks first, and for Sam it is refused.
- **Follow-ups of an agent.** `create_issue` and `change_issue` take `"deal":"<ID>"`, `find_issues` takes `{"deal":["any"]}`, and `find_deals` takes `{"followUp":["none"]}`. A project of another customer answers with the sentence of the screen, and nothing changes.
- **Fields of an agent.** `change_deal` takes `{"id":"<ID>","fields":[{"name":"Type of work","value":"Website"}]}`. With `"Hours"` and `"many"` it answers `Hours takes a number`, with a choice that is not there it lists those that are, and nothing changes. `find_deals` takes `{"fields":[{"name":"Hours","from":10}],"orderField":"Hours"}`.
- **An agent closes a deal.** `tell mira 'Calls: [[{"name":"close_deal","input":{"id":"<ID>","to":"won","project":{"name":"Shop","lead":"Ana"},"followUps":[{"key":"FOR-1","then":"move"}]}}]]'`. The card has the values, the project, its lead and every open follow-up, and nothing is saved before `Allow once`. Win it as a person first: allowing it then changes nothing and says so. `{"to":"lost","reason":"price"}` and `{"to":"open"}` ask too. `find_deals` takes `{"state":["won"],"renewal":["due"]}`, and `create_deal` takes `{"renews":"<ID>"}`.
- **The report of an agent.** `tell mira 'Calls: [[{"name":"read_sales_report","input":{"period":"year","owner":"Ana"}}]]'`. Open `Read the sales report`, then the line `Read the sales report · This year, Ana`: it has the numbers of the screen for the same period and owner.
- **Activity of an agent.** `tell mira 'Calls: [[{"name":"log_activity","input":{"on":"deal","id":"<ID>","kind":"email","day":"2027-01-04","contacts":["<ID>"],"text":"Ren asked for the price.","messageId":"<a1@northstar.example>"}}]]'`. The deal has it with the name of the agent and `Open thread`. The same call again answers that it is there already, and the activity has one.
- **Work of an agent.** With `use_model follows`, comment `@Cleo Calls: [[{"name":"log_activity","input":{"on":"deal","id":"<ID>","kind":"comment","text":"The offer is ready."}}]]` on the deal. The comment of Cleo stands there and is in the inbox of whoever asked. `{"name":"search_pages","input":{"query":"too expensive"}}` finds the deal by what was said in a call.
- **Trash by an agent.** `tell mira 'Calls: [[{"name":"move_to_trash","input":{"kind":"issue","id":"FOR-1"}},{"name":"move_to_trash","input":{"kind":"company","id":"<ID>"}}]]'`. Two cards open, and the one of the company names its contacts. Ana still finds both. After `Allow once` on each, both are in Trash. `restore` with the same input asks again and brings them back.
- **Import.** Write a file with `Name,Email,Company,Badge` and rows for Ren, for two people at `Quill Labs` and an empty one. Open `$WORK/sales/contacts/import` as Mira and choose the file. The preview says 2 new, 1 known and 1 left out, and `Badge` is left out. Choose `New field: Badge (number)` for it, then import. Ana sees both within 5 seconds, each with one line in the activity. The same file again says that everything is here already.
- **Undo an import.** Change the role of one as Ana. On the page of the import choose `Undo import` as Mira. The question names the new field that stays, because the changed one has a value. The other one is gone, and the changed one stays with `Quill Labs` and is listed.
- **Export.** Filter the companies, choose `Export these N as CSV` in `…` and open the file: it has these rows, in this order, with all fields. The import reads it and finds nothing new.
- **Merge.** Give two companies a project, an issue, a deal and a contact each, and different websites. On the first choose `Merge with another company`, pick the second, choose its website and merge. The first has all of it. Ana, who has the second open, is led to the first and stays on her tab. The website of the first still finds it when someone adds a company. A saved view of deals with the second as `Customer` has the first now.
- **Import by an agent.** With `use_model follows`, send a file with `Calls: [[{"name":"import_customers","input":{"action":{"what":"import","file":"<name>","kind":"contact"}}}]]`. The card has the numbers, and nothing is there before `Allow once`. `"what":"look"` needs no card. `{"name":"merge_customers","input":{"kind":"company","stays":"<ID>","other":"<ID>","take":["Website"]}}` asks too.
- **Proof.** Run `app proof mira sales/company`, `app proof mira sales/deals`, `app proof mira sales/reports` and `app proof ana sales/trash`.

## Gotchas

- `Name` also matches `Edit name` and `Lea Brandt` also matches `Write to Lea Brandt`. Use `{ exact: true }`.
- Only a whole domain counts. `maps.northstar.example` is another company than `northstar.example`.
- The company of a contact stays when the address changes.
- The first address is the one to write to. The order changes only by removing and adding.
- A contact who was restored without the company shows `No company` until the company is back.
- The company of a new contact can be in Trash. The dialog keeps the words and says what to do.
- The activity says nothing of links, and nothing of a project or an issue that gets or loses the company.
- `Issues` of a company has no saved views and no filter `Customer`.
- A deal is restored only after its company.
- A deal counts in `Reports` by the day it was won or lost, not by the day someone said so.
- `Won monthly` and `Days to win` lead to all won deals of the period. The chart of months leads there by its bars, and by keyboard as a table.
- `Follow-ups` has no saved views, and no deals at its end while someone filters.
- A day that is `Today` or late in a list follows the time zone of the workspace.
- Values that change after winning leave the line in the activity as it was.
- A follow-up that was left on a closed deal is in `My issues`, not in `Follow-ups`.
- A renewal in Trash no longer counts, so another one can be started.
- A new deal stays in the list where it was made. The notice opens it.
- An amount is above 0 or none.
- A new field stands on every page within 5 seconds. A fourth one is in a table only while it orders it.
- A call that was logged late stands at its day, not at the top. The activity opens in full after logging, so it is on the screen.
- A call, meeting or email is news only for those it names.
- Changing a comment starts no agent, so the menu offers none there. What an agent writes starts none either.
- An address makes no company in an import, as it does when someone adds a contact. Only a column for the company does.
- A row of a deal needs a company and a stage. A stage that is not there has to be chosen below the columns, and so has the word for won and lost deals, which are left out otherwise.
- A long picker shows 50 names and says how many more there are. Type to find one.
- `Delete now` leaves pages and threads that name the contact as they are.
- The list in `Trash` loads when it opens. Reload it to see what someone else moved.
