# Sales

Sales has the companies a team works with and the contacts who work there. Everyone in the workspace sees and changes all of them, and so can every agent. An email address belongs to one contact and a domain to one company, so nobody is there twice.

## Sub-features

- `create` adds a company or a contact from a dialog. The address of a contact finds the company, or makes a new one.
- `known` opens the one that is there when someone adds its address or domain again, and says so. From Trash it offers to restore it.
- `lists` show every company and every contact, and those someone owns. Words and filters stand in the address of the page.
- `company` has a description, the relationship, owner, website, labels, contacts with a main one, links and the activity.
- `work` of a company is its projects and issues, each on a tab, and the first few of both on `Overview`. A new one starts with the company as its customer.
- `contact` has a role, company, owner, phone, link, email addresses and the activity.
- `do-not-contact` marks a contact in every list and takes away each link to mail and phone.
- `links` lead to pages and web addresses. A page names the companies it is linked to, and one that someone may not open is not there for them.
- `labels` are those of issues. The question before deleting one counts issues and companies.
- `trash` takes a company away with its contacts for up to 30 days and brings back the same ones.
- `delete-now` deletes a contact for good, also from the history of the company.
- `leaving` counts the companies and contacts of whoever goes, then clears their owner.
- `agents` find, read, create and change companies and contacts, see the projects and open issues of a company, create labels, and move companies, contacts, issues, projects and objectives to Trash and back after someone allowed it.

## How to get to it (user POV)

- Choose `Sales` in the sidebar. It opens on `Companies`. `My companies`, `Contacts` and `My contacts` stand below, and `Trash` is at the bottom.
- `New company` and `New contact` are at the top. `Add contact` on a company adds one who works there.
- `Filter` and the box to find something are above each list.
- The pencil changes the name, the description or role, and the website, phone and link. Relationship, owner, labels and the company of a contact open a menu.
- `…` beside a contact of a company has `Make main contact`. `…` beside an address has `Copy address`, `Edit address` and `Remove address`.
- `Overview`, `Projects` and `Issues` are tabs under the name of a company. `+` beside `Projects` and `Open issues` adds one.
- `Copy link` and `…` are at the top of each page. `…` has `Move to Trash`, and for a contact also `Delete now`.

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
- **Work.** On `$COMPANY` choose `New project`, which has `Customer: Northstar`, and create `Northstar pilot`. In the tab `Issues` choose `New issue`: the dialog has the customer too. `app as ana goto "$COMPANY"` shows both. Give the issue the project `Northstar pilot`: it stays in the list. Give it a project without a customer: it stays too. The table in the tab `Projects` has no column for the customer.
- **Do not contact.** Turn it on for Lea as Ana. The mark stands beside the name in the list and on the company, and no address is a link.
- **Links.** `Add link` on the company takes a page or a web address. The page has `Companies` with `Northstar` below its text.
- **Trash.** Move the company to Trash as Mira. The question says `Its 2 contacts go along.` and that projects and issues stay. They do not show it until it is restored. `app as ana goto "$WORK/sales/trash"` has all three, and each contact says with which company it went. The address of the company offers `Restore Northstar`, which brings back both contacts.
- **Delete now.** Choose `Delete now` in `…` of Lea. `Delete now` waits until her name is typed. Then she is in no list and not in Trash, and the activity of the company says `a deleted contact` where it named her.
- **Leaving.** Give Sam two companies, then remove Sam in `Teammates`. The question says `the owner of 2 companies`. Each has `No owner` afterwards, and its activity says why.
- **Another workspace.** As Ana, create a second workspace and open the company with its ID there: `This item is unavailable`, without its name.
- **Agent.** With `use_model follows`, `tell mira 'Calls: [[{"name":"create_customer","input":{"kind":"contact","name":"Ada Noor","emails":["ada@cobalt.example"]}}],[{"name":"find_customers","input":{"kind":"company","words":"cobalt"}}]]'`. Open `Searched once and created 1 contact`, then the line `Created the contact “Ada Noor” at the new company “Cobalt”.` and `Open Ada Noor`. A change has the shape `{"kind":"company","id":"<ID>","change":{"property":"relationship","to":"partner"}}` and goes to `change_customer`. The activity names the agent and has `Open thread`.
- **Trash by an agent.** `tell mira 'Calls: [[{"name":"move_to_trash","input":{"kind":"issue","id":"FOR-1"}},{"name":"move_to_trash","input":{"kind":"company","id":"<ID>"}}]]'`. Two cards open, and the one of the company names its contacts. Ana still finds both. After `Allow once` on each, both are in Trash. `restore` with the same input asks again and brings them back.
- **Proof.** Run `app proof mira sales/company` and `app proof ana sales/trash`.

## Gotchas

- `Name` also matches `Edit name` and `Lea Brandt` also matches `Write to Lea Brandt`. Use `{ exact: true }`.
- Only a whole domain counts. `maps.northstar.example` is another company than `northstar.example`.
- The company of a contact stays when the address changes.
- The first address is the one to write to. The order changes only by removing and adding.
- A contact who was restored without the company shows `No company` until the company is back.
- The company of a new contact can be in Trash. The dialog keeps the words and says what to do.
- The activity says nothing of links, and nothing of a project or an issue that gets or loses the company.
- `Issues` of a company has no saved views and no filter `Customer`.
- `Delete now` leaves pages and threads that name the contact as they are.
- The list in `Trash` loads when it opens. Reload it to see what someone else moved.
