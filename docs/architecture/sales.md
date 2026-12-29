# BIZ-1, BIZ-2, BIZ-9, BIZ-10 · Customers and sales

**Approved by the founder on 28 December 2026, together with the [decisions](../meetings/2026-12-28/sales.md). All ten steps are built: steps 1 to 4, [companies and contacts](README.md#customers), the customer of [projects](README.md#projects) and [issues](README.md#issues), [deals](README.md#deals), and [fields of your own](README.md#fields-of-your-own), step 5, [follow-ups](README.md#follow-ups), step 6, [comments, calls, meetings and emails](README.md#activity-of-sales), step 7, [search](README.md#search), links in text and [agents on a deal or a company](README.md#activity-of-sales), step 8, [won and lost deals and their renewals](README.md#won-lost-and-renewals), step 9, [import, export and merging](README.md#import-export-and-merging), and step 10, [reports](README.md#reports) and [saved views](README.md#saved-views) of deals.** The founder asked for a normal CRM and sales system for teams and agencies under 20 people, closely tied to issues and projects. It has no AI features of its own. The agents that exist do the work with tools, under the usual rules. [What such teams need](../research/crm.md) is the research behind it. The [prototype screens](../../design/Sales.figcraft) show how it looks, on the page Sales · Screens.

```mermaid
flowchart TB
    A[Agents] ==>|tools with On, Ask or Off| D
    A -->|tools| P
    K[Contact]:::new --> C[Company]:::new
    D[Deal]:::new --> C
    D ==>|won, becomes| P[Project]
    D ==>|its follow-ups are| I[Issues]
    P ==>|customer| C
    P --> I
    I ==>|customer| C
    classDef new stroke-width:3px,stroke-dasharray:6 4
```

Dashed boxes and thick arrows are new. Issues, projects and agents stay what they are and gain a link to a customer or a deal. Companies and deals also have pages, comments and news in the inbox, as projects and issues do.

**Change.** A project and an issue can belong to a customer. A page for each customer shows its projects, deals, open issues, contacts and all that happened. Deals move through a pipeline, and what is to do next on a deal is an issue. A won deal becomes a project.

## One thing for each job

The plan adds as few new ideas as possible. Whatever Runhall has already is used and not built a second time.

| Job in a CRM           | Other products               | Runhall                                                                                       |
| ---------------------- | ---------------------------- | --------------------------------------------------------------------------------------------- |
| Task, next activity    | Their own list of activities | **An issue** linked to the deal, with assignee, day, agent, comments. It is also in My issues |
| Delivery after winning | Another product              | **A project** with the same customer                                                          |
| Notes about a customer | A notes field                | **Pages** of the company brain, linked to the customer                                        |
| Discussion             | Notes                        | **Comments** as on issues, with `@` for teammates and agents, and news in the inbox           |
| Labels, Trash, search  | Their own                    | **The same** labels, 30 days in Trash, one search                                             |
| Lists and boards       | Their own                    | **The list, board, filters and keys of issues**                                               |
| AI                     | An assistant inside the CRM  | **The agents of the workspace**, with a tool for everything a person can do                   |

## How it fits into the rest

| Place            | What is new there                                                                                                                                 | Picture                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| **A project**    | Property **Customer**, chosen when creating it or later. The deals behind it and the main contact on the right. A column in the table of projects | [Project](../../design/sales/04-project.png)                |
| **An issue**     | Properties **Customer** and **Deal**. An issue in a project of a customer has its customer without a click, and any other can have its own        | [Follow-up](../../design/sales/06-follow-up.png)            |
| **Issues**       | Filter and group by customer, filter by deal, group by due day. Saved views keep all of it                                                        | [By customer](../../design/sales/05-issues-by-customer.png) |
| **An objective** | Nothing. It sees the projects of customers as before                                                                                              |                                                             |
| **Pages**        | `<company:ID>`, `<contact:ID>` and `<deal:ID>` show the name as it is now, like `<issue:12>`. A page can be linked to a customer and a deal       |                                                             |
| **Search**       | Companies, contacts, deals and what was logged, by words and meaning. Commands for a new company, contact and deal                                |                                                             |
| **Inbox**        | News when someone makes me the owner, mentions me, comments on what I follow, or wins or loses a deal I follow                                    |                                                             |
| **Agents**       | `@Cleo` on a deal or a customer starts or continues a thread, as on an issue. A follow-up can be given to an agent, because it is an issue        | [Agent](../../design/sales/09-agent.png)                    |
| **Members**      | Whoever leaves no longer owns companies, contacts and deals. The question before says how many                                                    |                                                             |

**The customer of an issue** is that of its project. If the project has none, it is that of its deal, and if there is no deal, the one that somebody set on the issue. So a bug that Northstar reports in our own product can be in the internal project `Runhall app` and still belong to Northstar. `customerOf` is the only place that knows this order.

| Customer of the project                                     | Set on the issue | Customer of the issue |
| ----------------------------------------------------------- | ---------------- | --------------------- |
| Northstar                                                   | Nothing, or any  | Northstar             |
| None, no project, or the project or the company is in Trash | Halden Studio    | Halden Studio         |
| None, no project, or the project or the company is in Trash | Nothing          | None                  |

The project only covers what is set on the issue. Only somebody who sets the customer of that issue changes it, and nothing that happens to projects does. While the project has a customer, setting another one on the issue is refused with a sentence that says why.

**A customer is a company.** Any company can be chosen, also a prospect, because work can begin before a deal is won. For a private client one adds a company with that name.

## A deal from the first call to the project

```mermaid
sequenceDiagram
    actor Jay
    participant D as Deal Customer portal
    participant I as Issue FOR-61
    participant P as Project Northstar portal
    actor Mira
    Jay->>D: New deal for Northstar, sent by Kai
    Jay->>D: Add follow-up “Ask Ren about the board”, Tuesday
    D->>I: An issue, assigned to Jay, due on Tuesday
    Note over I: In My issues, and in Sales under Follow-ups
    Jay->>D: Log a call with Ren
    Jay->>I: Done
    D-->>Jay: Mark “No follow-up” until there is a next one
    Jay->>D: Won, with start, end and a new project
    Note over D,P: One transaction
    D->>P: Customer, lead Mira, home page, links
    D->>I: Open follow-ups are finished, moved or left
    P-->>Mira: News in the inbox
```

- **A follow-up is an issue with a deal.** On a deal one types a title and a day and presses Enter. The card on the board shows the open one that is due first. An open deal without one is marked **No follow-up**.
- **Follow-ups in Sales is the list of issues**, filtered to those with a deal and grouped by due day. It ends with the open deals that have none.
- **Won** asks for values, start and end, and offers a new project, an existing one or none. The home page of a new project starts with the description of the deal. For each open follow-up one chooses **Done**, **Move to the project** or **Leave**.
- **Lost** asks for a reason and offers to cancel the open follow-ups. **Reopen** brings back a won or lost deal. A project that was made stays.
- **Renewal.** A won deal with a monthly value and an end is listed under Renewals from 60 days before. **Start renewal** makes a new deal with the same customer, contacts, values and project.

## Agents can do everything a person can

Every pull request ships the tools for what it adds. Rules are the ones each agent has today: **On**, **Ask** or **Off** for each tool, with **Allow in this thread** and **Always allow** on the card. The last column is only the rule before an editor chooses another.

| Tool                                                | What it does                                                                                                                              | Starts on |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `find_customers`, `read_customer`                   | Companies or contacts by words and filters, and one with its deals, projects and open issues                                              | On        |
| `create_customer`, `change_customer`                | All properties, own fields, labels, contacts, pages and links of a company or contact                                                     | On        |
| `find_deals`, `read_deal`                           | The filters of the board, and one deal with follow-ups, contacts and activity                                                             | On        |
| `create_deal`, `change_deal`                        | All properties, also the stage and own fields                                                                                             | On        |
| `log_activity`                                      | A comment, call, meeting or email on a deal or a company                                                                                  | On        |
| `read_sales_report`                                 | The numbers of Reports, for any period and owner                                                                                          | On        |
| `create_label`                                      | A new label for issues, companies and deals, which agents cannot do yet                                                                   | On        |
| `close_deal`                                        | Won, lost or reopened, with the project and the open follow-ups                                                                           | **Ask**   |
| `merge_customers`                                   | Makes two companies or contacts one. It cannot be undone                                                                                  | **Ask**   |
| `import_customers`                                  | Brings in a CSV file from the thread after a preview, and undoes an import. With a new field, `change_sales_settings` has to allow it too | **Ask**   |
| `change_sales_settings`                             | Stages, fields and currency. Only for a person who is an admin                                                                            | **Ask**   |
| `move_to_trash`, `restore`                          | Companies, contacts, deals, and also issues, projects and objectives, which agents cannot do yet                                          | **Ask**   |
| `find_issues`, `create_issue`, `change_issue`       | Exist. They gain `customer` and `deal`, so agents plan and finish follow-ups with them                                                    | as now    |
| `find_projects`, `create_project`, `change_project` | Exist. They gain `customer`                                                                                                               | as now    |

- **Email and calendar come from connected accounts, as today.** A private agent uses the accounts of its person and a public one [its own](README.md#tool-identity). Nothing is synchronized by itself.
- **One thread for each deal or customer and agent**, by the rules of [issues](README.md#issues). Whoever cannot open a thread sees only what the agent wrote on the deal.
- **Everyone can read what is logged.** The descriptions of the tools say so, as those for issues do.
- **What stays with people:** **Delete now** for a contact, downloading an export, and saved views, as with issues today. As before, an agent does not give an issue to another agent, which `delegate` is for, and a mention by an agent starts no work. An agent also changes and deletes no comment or logged call, and follows nothing, as with issues.

## Email through agents

Agents take the place of a synchronized mailbox. With this plan they do it when asked. One feature is missing for them to do it by themselves, and that is schedules.

| What it takes                                | Where it comes from                                                                                                                                                     |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reading and sending mail                     | Exists. An agent with a connected mail tool. Mail of the whole team goes to a public agent with a shared mailbox, and mail of one person to that person’s private agent |
| Knowing whose mail it is                     | PR 1. An email address belongs to one contact, and `find_customers` finds it                                                                                            |
| Writing it down in the right place           | PR 6. `log_activity` with day, contacts and a short text on the deal or the company                                                                                     |
| **Never the same email twice**               | PR 6. `log_activity` takes the Message-ID of the email, which is the same in every mailbox. A second attempt gets the first entry                                       |
| **Doing it every hour, without being asked** | **Missing.** [Schedules](../requirements/automation.md#run-2-run-on-a-cadence), a feature of their own, best built right after Sales                                    |
| Doing it the moment a mail arrives           | Later. [Signals](../requirements/automation.md#run-3-react-to-signals) need a public address                                                                            |

The instructions of the agent say what to log. The proposed text is: only mail with contacts that exist, a summary and not the whole mail, and nothing private, because everyone can read it. What agents are not made for is bringing in years of old mail, since every message costs model usage.

## The data

```mermaid
erDiagram
    COMPANY |o--o{ CONTACT : has
    COMPANY ||--o{ DEAL : has
    COMPANY |o--o{ PROJECT : "is the customer of"
    COMPANY |o--o{ ISSUE : "is the customer of, only if set by hand"
    CONTACT ||--o{ CONTACT_EMAIL : "each address once in a workspace"
    CONTACT }o--o{ DEAL : "takes part, one is the main one"
    CONTACT |o--o{ DEAL : "sent it to us"
    SALES_FIELD ||--o{ SALES_FIELD_VALUE : "name, type, choices, order"
    SALES_FIELD_VALUE }o--o| COMPANY : "or a contact"
    SALES_FIELD_VALUE }o--o| DEAL : "value"
    DEAL_STAGE ||--o{ DEAL : "name, order"
    DEAL |o--o{ ISSUE : "follow-ups"
    PROJECT |o--o{ DEAL : "delivers"
    DEAL |o--o| DEAL : renews
    LABEL }o--o{ COMPANY : "the labels of issues"
    LABEL }o--o{ DEAL : "the labels of issues"
    SALES_ACTIVITY }o--o| COMPANY : "comment, call, meeting, email"
    SALES_ACTIVITY }o--o| DEAL : "or about a deal"
    SALES_ACTIVITY ||--o{ SALES_ACTIVITY_CONTACT : "who took part"
    SALES_ACTIVITY_CONTACT }o--|| CONTACT : is
    SALES_FOLLOWER }o--o| COMPANY : "and what they have seen"
    SALES_FOLLOWER }o--o| DEAL : "and what they have seen"
    SALES_LINK }o--o| COMPANY : "pages and web addresses"
    SALES_LINK }o--o| DEAL : "pages and web addresses"
    WORK_EVENT }o--o| DEAL : "who changed what"
    CONVERSATION }o--o| DEAL : "work of agents"
```

| Record   | What it holds                                                                                                                                                                       |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Company  | Name, website, one line about it, relationship (prospect, customer, former customer, partner, other), owner, labels                                                                 |
| Contact  | Name, role, company, email addresses, phone, link, owner, **Do not contact**                                                                                                        |
| Deal     | Name, description, company, contacts, owner, stage, value once and monthly, closing day, source, who sent it, labels, project. When won: day, start, end. When lost: day and reason |
| Stage    | Lead, Qualified, Proposal and Negotiation at first. Admins rename, add, order and delete them. Won and Lost are fixed                                                               |
| Field    | Name, type (text, number, date or choice), choices and order, for companies, contacts or deals                                                                                      |
| Activity | A comment with replies, or a call, meeting or email with its day and contacts. A WhatsApp message is logged as an email or a comment                                                |

| Rule               | How                                                                                                                                                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two people at once | As with issues: a change names the value the person saw, and different properties never collide                                                                                                                        |
| A repeated request | The browser chooses the IDs, so nothing appears twice                                                                                                                                                                  |
| Customer of issues | The list of issues gets the customer of each project and deal once and works it out. Changing the customer of a project touches no issue                                                                               |
| No duplicates      | An email address belongs to one contact, and a domain to one company. A second one opens the first. gmail.com and the like make no company                                                                             |
| Last contact       | The day of the newest call, meeting or email. A comment does not count. That of a company includes its deals                                                                                                           |
| Activity           | The newest first. A company shows its own, that of its deals, and the updates of its projects                                                                                                                          |
| Own fields         | Admins add, rename, order and delete them. The type stays. Nobody has to fill one in. Each value is stored by its type, so filter and order are right. Deleting a field or a choice says first how many records use it |
| Merged             | `former_customer` keeps the ID and the domain of the one that went. Its links lead to the one that stays, and its domain finds that one                                                                                |
| Money              | Whole cents in one currency of the workspace. Changing it converts nothing, which the screen says                                                                                                                      |
| Trash              | A company takes its contacts and deals along. Its projects and issues stay and do not show it until it is restored, as issues do with a project. After 30 days the purge deletes it, also from search                  |
| Delete now         | For a contact who asks for it. Name, addresses and phone are gone at once, and logged activity stays without the name                                                                                                  |
| Who sees and edits | Everyone in the workspace and every agent, as with issues. Confidential details go on a restricted page                                                                                                                |

`work_event`, `passage` and `conversation` gain columns for a company, contact or deal, as they did for projects. Comments get a table of their own, `sales_activity`, because those of issues hang on the issue in their key. The boxes, mentions and replies on the screen are the same components.

## Screens

| Place in **Sales** | What is there                                                                                                                        | Picture                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| **Deals**          | Board by stage, or a table with one row for each deal. Filter, order, and the sum of what is visible. My deals, Won and Lost         | [Board](../../design/sales/01-deals.png)                                                  |
| A deal             | Description, follow-ups, a box for a comment, call, meeting or email, activity. Properties, contacts, pages and threads on the right | [Deal](../../design/sales/02-deal.png)                                                    |
| Won                | Values, days, the project and the open follow-ups                                                                                    | [Won](../../design/sales/08-won.png)                                                      |
| **Follow-ups**     | Issues with a deal by due day, and deals without one                                                                                 | [Desktop](../../design/sales/07-follow-ups.png), [phone](../../design/sales/13-phone.png) |
| **Companies**      | Table with relationship, main contact, owner, labels and last contact                                                                |                                                                                           |
| A company          | Overview with the contacts, Deals, Projects and Issues. The tab Issues is the list of issues with its toolbar, as in a project       | [Customer](../../design/sales/03-customer.png)                                            |
| **Contacts**       | Table with company, role, email, owner and last contact. Import and export, as in Companies and Deals                                | [Import](../../design/sales/11-import.png)                                                |
| **Renewals**       | What ends within 60 days, and what comes later                                                                                       | [Renewals](../../design/sales/10-renewals.png)                                            |
| Settings, Sales    | Fields, stages and currency, for admins                                                                                              | [Settings](../../design/sales/14-settings.png)                                            |
| **Reports**        | Won once and monthly, share of deals won, days to win, open deals by month, sources, reasons for losing. Each leads to its deals     | [Reports](../../design/sales/12-reports.png)                                              |

Keys are those of issues: `C` for a new deal, `F` for the filter, `J` and `K` to move, `V` for board or table.

## Scope

**Outcome.** An agency of ten leaves its spreadsheet or Pipedrive. Whoever opens a customer sees what was sold, what is being delivered, what is open and what was said last. An agent can do all of it when asked.

**Decided with this plan.** One area **Sales** instead of the two entries of [24 December](../meetings/2026-12-24/decisions.md#biz), because in a small team the same people use both. It opens on Deals, as BIZ-10 says, and on Companies until deals exist. Stages can be edited, and own fields are part of it, as the founder decided on 28 December. Labels take the place of an industry in BIZ-9.

**What the stories get.** [BIZ-9](../requirements/business.md#biz-9-browse-companies-and-contacts) and [BIZ-10](../requirements/business.md#biz-10-manage-deals-in-a-sales-table) are covered. Of [BIZ-1](../requirements/business.md#biz-1-maintain-a-lightweight-crm) the second criterion is covered, and the first as far as someone or an agent logs the meeting or email. Of [BIZ-2](../requirements/business.md#biz-2-follow-up-on-warm-leads) an agent can reply when asked and record that someone opts out.

**Not included, because a base is missing.** Agents that read mail and follow up by themselves need schedules. A form on a website needs a public address. Booking free slots needs both. Meetings that log themselves need recording.

**Not included, proposed for later.** A synchronized mailbox, sequences and mass mail, own fields on issues and projects, required and calculated fields, several pipelines or currencies, probability and sales targets, products and quotes, [invoices](../requirements/business.md#biz-7-track-outstanding-invoices), a link to an outside CRM, a customer portal, and several customers on one issue, such as three that ask for the same feature. The last one is the likeliest to be missed first.

**Base.** `main` with [saved views](README.md#saved-views) from [#65](https://github.com/felixuhmann/runhall/pull/65).

## Implementation

```mermaid
flowchart LR
    P1[1 Companies, contacts] --> P2[2 Customer of projects and issues]
    P1 --> P3[3 Deals and pipeline]
    P3 --> P4[4 Fields of your own]
    P2 & P3 --> P5[5 Follow-ups]
    P3 --> P6[6 Activity and news]
    P6 --> P7[7 Search, links, mention an agent]
    P5 --> P8[8 Won, lost, renewals]
    P4 & P5 & P6 --> P9[9 Import, export, merge]
    P8 --> P10[10 Reports and saved views of deals]
```

The customer of a project comes second, so it is useful before there is a pipeline. 2 and 3 can run at the same time in separate worktrees, and so can 4, 5 and 6.

| PR  | Change, each with its tools                                                                                                                                                              | Affected paths and what is reused                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Companies and contacts with owner, labels, pages and links, Trash, and **Sales** in the rail. `move_to_trash` and `restore` also for issues, projects and objectives, and `create_label` | New: a migration, `customer-contracts.ts`, `customer-domain.ts`, `customer-filter.ts` and `link-contracts.ts` in shared, `domain/customer.ts`, `services/customers.ts`, `company-records.ts`, `contact-records.ts`, `services/tools/customers.ts`, `labels.ts` and `trash.ts`, `components/sales/`, `sales-panel.tsx`, `routes/sales.tsx`, `customer.tsx`. Changed: `schema.prisma`, `endpoints.ts`, `routes.ts`, `registry.ts`, `labels.ts`, `people.ts`, `purge.ts`, `app-sidebar.tsx`. What projects and customers share moved up from `components/projects/`: `activity.tsx`, `filters.tsx`, `title.tsx`, `work-links.tsx`, `text-dialog.tsx`, `use-edit.ts`                   |
| 2   | **Customer** on projects and issues: property, column, filter, group and saved views. Projects and Issues on the page of a company                                                       | New: a migration, `screen-tabs.tsx`, `issue-line.tsx`, `company-work.tsx`, `open-company.tsx`. Changed: `project-contracts.ts`, `issue-contracts.ts`, `issue-filter.ts`, `services/projects.ts`, `services/issues.ts`, both files of tools, `components/projects/properties.tsx`, `new-project-dialog.tsx`, `project-table.tsx`, `components/issues/properties.tsx`, `change-dialog.tsx`, `toolbar.tsx`, `components/sales/pickers.tsx`, `routes/customer.tsx`. Reused: `IssueView`, as the tab Issues of a project does                                                                                                                                                           |
| 3   | Deals with all properties, stages and currency in Settings, board and table with filter, order and sum                                                                                   | New: a migration, `deal-contracts.ts`, `deal-filter.ts` in shared, `services/deals.ts`, `deal-records.ts`, `services/tools/deals.ts`, `routes/deals.tsx`, `deal.tsx`, `sales-settings.tsx`. Reused: cursor lists, `use-edits.tsx`, `use-drag.ts`, the board and the keys of issues. Changed: `app-sidebar.tsx`                                                                                                                                                                                                                                                                                                                                                                     |
| 4   | Fields of your own on companies, contacts and deals, managed in Settings. In properties, as columns, in the filter and the order                                                         | New: a migration, `sales-field-contracts.ts` and `sales-field-filter.ts` in shared, `domain/field-tools.ts`, `services/sales-fields.ts`, `sales-field-records.ts`, `components/sales/fields.tsx`, `field-filters.tsx` and `field-settings.tsx`. Changed: `routes/sales-settings.tsx`, `deal-filter.ts`, `services/deals.ts`, `services/customers.ts`, `tools/deals.ts`, `tools/customers.ts`. Reused: `PropertyRow`                                                                                                                                                                                                                                                                |
| 5   | **Deal** on issues, follow-ups on the deal and its card, **No follow-up**, group by due day, and Follow-ups                                                                              | New: a migration, `routes/follow-ups.tsx`, `components/sales/follow-ups.tsx`, `next-follow-up.tsx`, `deals-without.tsx`, `use-create-issue.ts`, `use-follow-ups.ts`. Changed: `issue-contracts.ts`, `issue-filter.ts`, `deal-filter.ts`, `services/issues.ts`, `tools/issues.ts`, `tools/deals.ts`, `components/issues/`, `deal-board.tsx`, `deal-table.tsx`. Reused: `IssueView`                                                                                                                                                                                                                                                                                                  |
| 6   | Comments, replies and `@` for teammates. Calls, meetings and emails. Followers and news in the inbox. Last contact, and one activity for a company                                       | New: a migration, `sales-activity-contracts.ts` in shared, `domain/sales-activity.ts`, `services/sales-activity.ts`, `sales-activity-records.ts`, `services/tools/sales-activity.ts`, `components/sales/logged.tsx`, `written.tsx`, `use-comment-place.ts`. Reused: `comments.tsx`, `comment-box.tsx`, `mentions.ts`. Changed: `services/inbox.ts`, `inbox-contracts.ts`, `routes/inbox.tsx`, `customer-filter.ts`                                                                                                                                                                                                                                                                 |
| 7   | Search by words and meaning, the three links in pages and answers, and `@` for agents on a deal and a company with their threads                                                         | New: a migration, `services/sales-work.ts`, `sales-search.ts` and `agent-work.ts`, `sales-search-records.ts`, `lib/live-links.ts`, `live-name.tsx`, `components/sales/customer-name.tsx`. `components/work-threads.tsx` came from `components/issues/`. Reused: the part for threads of `issue-work.ts`, now in `agent-work.ts`. Changed: `passages.ts`, `services/search.ts`, `tools/pages.ts`, `tools/flag.ts`, `model-request.ts`, `search-menu.tsx`, `live-links.tsx`, `schema.ts`, `paste.ts`, `markdown.tsx`, `comments.ts`, `conversations.ts`, `thread-bar.tsx`, `routes/deal.tsx`, `routes/customer.tsx`                                                                  |
| 8   | Won with the project and follow-ups, lost with a reason, reopen, renewals                                                                                                                | New: a migration, `closing-contracts.ts` and `renewal.ts` in shared, `services/closing.ts`, `project-of-deal.ts`, `tools/closing.ts`, `components/sales/won-dialog.tsx`, `lost-dialog.tsx`, `closing.tsx`, `closing-fields.tsx`, `renewal.tsx`, `components/projects/deals.tsx`, `use-closing.ts`, `routes/renewals.tsx`. Reused: creating a project in `services/projects.ts`, split so that it can join a transaction. Changed: `deal-filter.ts`, `services/deals.ts`, `deal-records.ts`, `sales-activity-records.ts`, `tools/deals.ts`, `tools/projects.ts`, `sales-panel.tsx`, `deal-table.tsx`, `deal-properties.tsx`, `routes/deals.tsx`, `deal.tsx`, `project.tsx`          |
| 9   | Import of companies, contacts and deals from CSV with a preview and **Undo import** for 30 days. Export as CSV. Merge two companies or contacts                                          | New: a migration, `csv.ts`, `sales-import-contracts.ts` and `sales-merge-contracts.ts` in `packages/shared`, `domain/import-columns.ts`, `import-in-words.ts`, `sales-import.ts` and `sales-merge.ts`, `services/sales-import.ts` and `sales-merge.ts` with their records and tools, `routes/sales-import.tsx`, `merge-dialog.tsx`, `list-menu.tsx`, `first-options.tsx`, `lib/sales-import.ts` and `sales-export.ts`. Reused: `customer-domain.ts`, the filters and tables of the lists. Changed: `services/customers.ts`, `customer-name.tsx`, `pickers.tsx`, `filters.tsx`, `change-dialog.tsx`, `routes/sales.tsx`, `routes/deals.tsx`, `routes/customer.tsx`, `work-done.tsx` |
| 10  | Reports, and saved views of deals                                                                                                                                                        | New: a migration, `period.ts`, `sales-report.ts` and `view-contracts.ts` in shared, `services/tools/sales-report.ts`, `routes/sales-reports.tsx`, `components/sales/report-cards.tsx` and `report-choices.tsx`, `lib/views.ts`, `components/shell/views-group.tsx`. Changed: `issue-filter.ts`, `deal-filter.ts`, `view-records.ts`, `services/views.ts`, `components/view-actions.tsx`. Reused: `chart.tsx` as in Spending                                                                                                                                                                                                                                                        |

**What turned out different in step 1.**

- A domain is the whole host of a website or an address, so a subdomain is another company. The server knows no list of public suffixes.
- A company in Trash keeps its domain and its addresses. Whoever adds them again is led to it and can restore it.
- Contacts have no pages or links of their own beside the one link, such as a profile. Pages belong to the company.
- The activity says nothing of links, as with projects, because a link can be hidden.
- Trash of Sales is one list for both kinds. **Delete now** is there and on the page of a contact, and has to be confirmed with the name.
- Whoever leaves stops being owner of every company and contact. There is no closed one that keeps the name, as an issue has.
- `restore` lists what is in Trash when an agent gives an ID that is not there, because no other tool shows Trash.
- The company of a page is named below its text, and `read_page` returns it.

**What turned out different in step 2.**

- An issue in a project without a customer can have one of its own, which the plan had left open. The table above has the rule.
- The contacts of a company stand on its Overview, with everything that can be done to them. Step 3 adds the tab with all of them in a table.
- A board grouped by customer has a column for each customer of an open project, also an empty one, as it has for open projects.
- When the project has a customer, dragging an issue to another one changes nothing. A message says why, as `Shift+C` and the menu do.
- The filter `Customer` has a box to search, because a team can have hundreds of companies.
- With 275 customers a board took three seconds to appear. Now only the columns near the screen draw their cards.
- `create_issue` takes the customer of the parent when the call names none and the project has none.
- The list of issues sends the name of each customer in use and the customer of each project with every answer. With 275 customers and 200 projects that is 28 KB, and the browser needs both.
- The question of an agent before it moves an issue or a company to Trash names what stays only when there is some.

**What turned out different in step 3.**

- A deal has no state yet. Open, won and lost come with step 8, which adds the column together with the dialogs that set it. Until then every deal is open.
- An amount is above 0 or none. **Value** orders by the first year, once and twelve times monthly, because two amounts need one order.
- Names of stages are there once, whatever the case, and have at most 40 characters. Won and Lost are refused.
- Deleting a stage suggests the one before it for its deals. Those in Trash move too.
- A deal in Trash can be restored only when its company is not in Trash.
- The contacts of a deal can work at any company, because agencies and partners take part.
- The currencies are those with hundredths, so not the yen.
- One tool, `change_sales_settings`, and one endpoint change stages and currency. The access history says nothing of them, because they are no access.
- `change_deal` takes several properties in one call, because an agent often learns stage, value and day at once.
- The description is written as Markdown in a dialog, not in the editor of issues, which needs a history of its texts.
- `routes/sales-settings.tsx` exists since this step.

**What turned out different in step 4.**

- A table shows only three fields, and the others are on the page of the record. The plan had columns for all, which nobody can read with ten of them.
- The dialogs for a new company, contact and deal do not ask for fields. People fill them in on the page. Agents can give them when they create something.
- Companies and contacts are ordered by name or by a field. They had no order to choose before.
- A choice cannot be created without choices, but all of them can be deleted afterwards.
- Deleting a field or a choice writes a line on each record that had it, with the value that is gone.
- The questions about deleting count what is not in Trash. The values of what is in Trash go too.
- Cells of companies and contacts only show a value, as their other cells do. Those of deals change it.
- Agents found a deal only with `find_deals`, not with the search in Company brain, until step 7. In a test with a real model, an agent that heard of “the portal” without the word deal wrote a page about it.

**What turned out different in step 5.**

- The refusal of two customers works in both directions, so an issue in a project of Northstar cannot get a deal of Halden Studio either. Another customer for a project or a deal is never refused, because it would stop someone for the sake of an issue they do not see.
- Groups by due day have **Closed** at the end, because what is closed is due no more. Dropping on Overdue, This week and Later does nothing, and they have no `+`.
- A follow-up in Trash or finished is none. One with a day comes before one without.
- The page of a deal has a line to type into at all times instead of a `+` that opens one.
- **My follow-ups** is a second entry in the panel, as My deals is, instead of a switch above the list.
- The deals without a follow-up go away while someone filters, because the filters are about issues.
- The order of deals stays Closing day. **Follow-up** is one of the orders.
- An issue shows its customer and deal in every list, not only in Follow-ups. Late days are red in every list too.
- The page of an issue has the contacts of its deal, as the picture shows. They are read there and changed on the deal.
- `create_issue` below a parent takes the deal of the parent only when it fits the project that the call names.

**What turned out different in step 6.**

- What someone writes belongs to a company or to a deal, never to both. So it stays with a deal that gets another customer.
- Only comments have replies. A call, meeting or email needs a day that is not to come, and a text. Its contacts can be left out.
- Followers hear of comments. A call, meeting or email is news only for those it names, because many are logged and most need no answer. News of a won or lost deal come with step 8.
- Whoever becomes the owner hears of it and follows from then on. Deals and companies from before this step have no followers yet.
- A contact has no comments and no followers. Its page shows the calls, meetings and emails it took part in, and each leads to its deal or company.
- On the page of a company, what was written on a deal can only be read. It leads to the deal, where one answers.
- A call, meeting or email stands at the day it took place, not at the moment someone logged it.
- The button says **Log email**, not Send, because nothing is sent. The Message-ID is not on the screen, because only agents have it at hand.
- A Message-ID counts for the whole workspace, also when the first email is on another deal or in Trash. Deleting the email frees it.
- The database keeps last contact nowhere. It is worked out from the activity, without what is deleted or in Trash.
- `find_customers` has an order, and `read_deal` and `read_customer` give the newest 30 lines with a way to read older ones.

**What turned out different in step 7.**

- An agent can be named in a call, a meeting and an email too, because they share the box with comments.
- A comment that names an agent takes the workspace alone, as everything in Sales does. So no lock for taking turns is needed, as issues have.
- `search_pages` returns companies, contacts and deals beside the pages, at most ten. There is no second tool for it. `find_deals` and `find_customers` keep their filter by words, so that a sum counts only what fits exactly.
- `search_pages` finds deals also for an agent whose `find_deals` is Off, as `read_page` already names the deals of a page. Everyone can see Sales.
- The passage of a contact and a deal has the name of its company, so that the name of a customer brings them too.
- A thread tells its agent the deal or company by its ID and not by its name, because a name is written by others. The first message has the name.
- The agent is told to answer every message from the deal there. Told to report once, as on an issue, a real model answered only the first of two.
- When a deal or a company is deleted for good, its threads stay and are like any other.

**What turned out different in step 8.**

- Winning takes the workspace alone, as everything in Sales does, and that is the lock on the deal.
- Won and lost deals are always a table. The panel has **Won deals** and **Lost deals**, and the board has only open ones.
- The dialog for Won also asks for the day it was won and the target day of the project, and offers to make a prospect or former customer a customer. This is on until someone turns it off.
- The page that the project gets says what the deal said when it was won. Changing one later leaves the other.
- A follow-up that moves to the project is no longer on the deal. One that is left stays on it, and is in My issues, but not in Follow-ups.
- The reasons for losing are Too expensive, Bad timing, Chose someone else, No need, No answer and Other, with a note in one line.
- Reopening asks nothing and is no news. An owner who has left is cleared then. Until then a closed deal keeps the name.
- A deal can have a project without being won, and a won one can get another later. A project of another customer is refused. When the project gets another customer afterwards, nothing changes, as with issues.
- A renewal takes no labels and no description along. It closes on the day the old deal ends and starts on the next, and its name gets the new year.
- Renewals also lists what ends later, below. The number in the panel counts only the first part.
- `close_deal` puts nothing into the project but the follow-ups it is told to. An agent adds further issues afterwards with `create_issue`, because it learns the ID of the project only then.
- `create_deal` starts a renewal. There is no tool of its own for it.

**What turned out different in step 9.**

- Import and export are in the `…` above each list, and import is in an empty list too. They are not only in Contacts, as the plan had it.
- [Papa Parse](https://github.com/mholt/PapaParse) reads and writes CSV, because the repository had no parser. It is one file without dependencies, runs in the browser and on the server, and goes on after a row that is not even. `csv-parse` stops there, and writing is another package. `uDSV` is faster, which does not matter for 10,000 rows, and little used.
- A file has at most 10,000 rows, 200 columns and 5 MB. The screen says so.
- A column that nobody knows is left out until someone gives it a property, a field or a new field. Only the owner and admins can make a new field, as in Settings.
- A contact and a company have no notes, so a column with notes goes to a field of type text, or for a company to its line.
- An address makes a contact belong to a company that is there or in the file. It makes no new company as adding by hand does, because a list of 500 people would bring hundreds that nobody chose. A company in its own column is made.
- A deal is known by its name and its company. A known one keeps its stage. A stage that is not there has to be chosen, or its rows are left out. Amounts are numbers in the currency of the workspace.
- A file brings open deals only. Rows of won and lost ones are left out, unless someone gives their word a stage. Closing a deal needs a day and a reason, which most files do not have in one form. An export says how each deal ended.
- Someone who is in Trash is left out, and the screen says so.
- Whoever imports does not follow what came, and an owner in the file gets no news.
- Anyone can undo an import, not only who did it. Used counts as changed: a company with a new contact, a deal or a comment stays. A company also stays when a contact there stays.
- When two merge, only what differs is a choice. What one of them has not comes from the other. **Do not contact** stays on when either has it.
- An agent has one thread for a company. When both have one, the thread of the one that goes stays for its readers and is like any other. The dialog and the card name these agents.
- Merging is no news for followers.
- An export has what the table shows, in its order, with all own fields. The description of a deal and its contacts beyond the main one are not in the table, so they are not in the file.
- A cell that a spreadsheet would run gets a tab before it, and the import takes it away again. German speakers get semicolons and a comma in numbers, because their spreadsheet expects them.
- An import of 5,000 rows holds the workspace for 2.4 seconds, and undoing it for 0.6. At its end it tells PostgreSQL how much there is now, because plans for the few rows from before made undoing it at once take over 20 seconds. Reading the file comes before. The lists draw 100 rows at a time and the pickers 50 names.

**What turned out different in step 10.**

- The browser has all deals, so Reports needs no endpoint and no service. One function in `packages/shared` counts for the screen and for `read_sales_report`. The [architecture](README.md#reports) says what each number means.
- Period and owner stand in a row below the bar, as filters do elsewhere, so that both are visible on a phone.
- The period can also be any two days. The picture has only names.
- The bars of the lists stand below their names, because an amount such as €56,500 + €1,800 a month needs the room.
- The filter of deals got **Closed** and **Lost because**, and **Closes** got **Before this month** and a period, so that a number can lead to its deals. `find_deals` has them too.
- **Won monthly** leads to all won deals and says how many of them bring new money each month, because no filter can tell which.
- Someone who logs a deal after winning it would make winning look faster than it was. Such a deal has no days to win.
- Views of deals share the table, the requests and the screen with those of issues. They stand below **Reports**, under **Views of deals**.
- My deals narrows a saved view like a filter, and **Clear filters** takes it away, as with issues.
- **Export** stands in the bar, so that it is visible on a phone. Its file is one table with a row for each number, because a spreadsheet filters and sums that more easily than five small tables. The picture says nothing about the file.
- When two companies merge, views of deals that filter by the other one follow, as those of issues do. The migration of this step replaces `merge_companies` for that.

**What a review of all steps changed.**

- An import of more than 30 days ago cannot be undone, also before the hourly job deletes it.
- Undoing an import leaves a new field that somebody renamed, moved or gave other choices, or that has a value, also in Trash. The question names the new fields that go and those that stay.
- An agent makes a new field with an import only when `change_sales_settings` allows it. The card of the import names the field and is the approval for both.
- Winning is refused when an amount, the start, the end, the project or the relationship changed since the dialog opened or the card was made. Losing has no such check, because it overwrites nothing that an open deal has.
- A row with a stage of its own never fills a known deal that is open. Until then a row marked Won did.
- Deleting a field or a choice says how many in Trash lose their value. Deleted labels, stages, fields and choices leave saved views, of issues too.
- **Days to win** and **Won monthly** lead to the won deals.

**Known limits.**

- A changed choice also counts as a change of its field, so a field from an import stays after someone added a choice and deleted it again.
- Deleting a choice writes a line in the activity of each record that had it. So such a record counts as changed and stays when its import is undone.
- The list behind **Won monthly** and **Days to win** has all won deals of the period, also those that add nothing to the number.
- An agent sometimes links an issue with its key, such as `<issue:FOR-4>`, although its instructions say the number. The screen does not make a link of that. One of the fifty answers of the real model had it.
- Won and lost deals cannot be imported, and the tools that find things return one list without pages.

### Risks

- **Saved views are stored (PRs 2, 5 and 10).** A new filter changes their format, so each migration changes `saved_view.settings` too, as the comment in `issue-filter.ts` demands.
- **The list of issues grows (PRs 2 and 5).** It is asked for every 5 seconds. It gets only the customers and deals that its issues and projects use, and the pickers load the rest. `test:speed` has to stay within its limits.
- **Sales in the lists of developers (PR 5).** Follow-ups are issues and so appear in Active. With ten open deals that is about ten rows, and the filter **Deal: none** hides them, also in a saved view. If this annoys people, Active leaves them out.
- **Issues that change hands (PR 5).** Moving a follow-up to a project with another customer is refused, also for agents and when several are changed at once.
- **Winning twice (PR 8).** The deal is locked first, so the second person sees that it is won, and there is one project.
- **Deadlock (PR 7).** The thread is locked first and the deal last, as with issues. The table of locks in [agent runs](agent-runs.md) gets a row.
- **An email with instructions in it.** Mail comes from strangers and can tell an agent what to do. Sending asks by default today, and so do closing, merging and Trash.
- **Undoing an import (PR 9).** Records that somebody changed or used since stay, and the screen lists them.
- **A large workspace (PR 9).** The lists of 5,000 companies and 5,000 contacts are 1.4 MB, and the browser asks for them every 5 seconds. A team of 20 rarely has as many. If it gets slow, they need to ask only for what changed, as issues do.

## Verification

Mira owns Forma, Ana is an admin, and Jay and Sam are members. Cleo is a public agent, and Scout is Jay’s private one. Today is Tuesday, 5 January 2027.

| PR  | Case               | Action                                                                                              | Expected evidence                                                                                                  |
| --- | ------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 1   | One domain         | Add Ren and Lea with addresses at `northstar.example`, then Northstar again from a second browser   | Two contacts, one company. The second attempt opens the first                                                      |
| 1   | Another workspace  | Open a company of Forma by its ID from a second workspace                                           | “Not found”, and no name or count anywhere                                                                         |
| 1   | Leaving            | Remove Sam, who owns two companies                                                                  | Both show no owner and say why                                                                                     |
| 1   | Trash by an agent  | Cleo moves an issue and a company to Trash                                                          | A card for each, nothing before **Allow**, and both can be restored                                                |
| 2   | Assign a customer  | Give Northstar pilot, which has 24 issues, the customer Northstar. Group issues by customer         | All 24 stand below Northstar at once in both browsers. No issue has a new line in its activity                     |
| 2   | Another customer   | Change the project to Halden Studio                                                                 | Its issues follow. An issue without a project keeps its own customer                                               |
| 2   | Own customer       | Set Northstar on an issue in Runhall app, which has none. Give the project a customer and remove it | The issue shows that of the project, then Northstar again. Setting another one meanwhile is refused with a reason  |
| 2   | Customer in Trash  | Put Northstar in Trash and restore it                                                               | The project stays, shows no customer, and has it again afterwards                                                  |
| 2   | Saved view         | Save the grouping by customer. Open a view that was saved before the migration                      | Both show the right issues                                                                                         |
| 2   | Speed              | 5,000 issues, 200 projects and 1,000 companies                                                      | The limits of `test:speed` hold                                                                                    |
| 3   | Same property      | Ana and Jay open a deal. Ana moves it to Proposal, then Jay to Negotiation                          | Jay sees Proposal and that Ana set it. One line in the activity                                                    |
| 3   | Sum                | Filter by Jay, sort by value, switch between table and board                                        | The same deals each time, and a sum that equals one added by hand                                                  |
| 3   | Delete a stage     | Delete Qualified, which has two deals                                                               | It asks where they go, and none is lost                                                                            |
| 4   | A new field        | Add the choice Type of work to deals. Jay sets App by hand, and Cleo sets Website on another deal   | Both values in properties, table and filter, with a line in the activity that names who set it                     |
| 4   | A wrong value      | An agent sets Hours to “many”, and Type of work to a choice that does not exist                     | Refused, with the type or the choices in the answer, and nothing changed                                           |
| 4   | Delete a field     | Delete Hours, which 31 deals use                                                                    | It says 31 first. Then it is gone from deals, filters and tools                                                    |
| 5   | A follow-up        | Add “Send the contract” for Friday on a deal of Halden Studio                                       | One issue, in My issues, in Follow-ups and on the card, with customer and deal. Closing it anywhere marks the deal |
| 5   | First due          | Follow-ups for 7 and 14 January, then one for 6 January                                             | The card shows 6 January                                                                                           |
| 5   | Wrong customer     | Put a follow-up of Halden Studio into a project of Northstar, by hand and as an agent               | Refused with a reason, and nothing changed                                                                         |
| 6   | Last contact       | Log a call from 3 January, then a comment                                                           | Last contact is 3 January                                                                                          |
| 6   | One email, twice   | Cleo and Scout each log the same email to Jay and the sales mailbox                                 | One entry in the activity. The second attempt gets the first                                                       |
| 6   | News               | Ana mentions Sam on a deal                                                                          | News for Sam, none for Ana                                                                                         |
| 7   | Mention an agent   | Mira writes `@Cleo` on a deal, then Ana does, 20 rounds at once                                     | One shared thread, both messages, an answer on the deal, no deadlock                                               |
| 7   | Private agent      | Jay mentions Scout, and Sam opens the deal                                                          | Sam sees the comment and no thread                                                                                 |
| 7   | Meaning            | Ask an agent why Brightwater hesitates. The reason stands only in a call                            | It names the reason and links the deal                                                                             |
| 8   | Won once           | Two browsers win Customer portal, and one request is repeated                                       | One project with customer, lead, home page and links. FOR-61 is done and FOR-66 is in the project                  |
| 8   | Renewal            | Deals that end in 59, 60 and 61 days. Start one renewal twice                                       | Two are listed, and there is one new deal                                                                          |
| 8   | An agent closes it | Tell Cleo what the [picture](../../design/sales/09-agent.png) says                                  | A logged call, a card, then a project with Mira as lead and two issues. With the rule On there is no card          |
| 9   | Import             | A file with 212 rows, 23 of them known and 8 empty. Import it twice, then undo                      | The numbers of the preview, no duplicates, and everything as before                                                |
| 9   | Merge              | Merge two companies that both have projects, issues and deals                                       | One company with all of them                                                                                       |
| 10  | Reports            | Forty deals with a known result                                                                     | Every number equals one counted by hand, on the screen and from the tool                                           |
| All | Same power         | For each action on the changed screens, ask an agent to do it                                       | It can, or the plan names why not                                                                                  |
| All | Real model         | Ten jobs across sales and work, such as “which customers have a late project and a renewal soon?”   | Read all ten. At least nine are right                                                                              |
| All | Nothing else moved | The existing tests of issues, projects, threads, inbox and search                                   | They pass without a changed expectation, except where a customer, a deal or a tool is new                          |

- [x] Run `pnpm run catalog` and `pnpm run verify` in every PR, `pnpm run test:db` and `pnpm run test:e2e` in all, `pnpm run test:speed` alone in 2, 3 and 5, and `pnpm run test:crashes` in 1, 7 and 8. The full suites ran on GitHub. `test:speed` in 5 was over its limit on a busy computer, and passed in 9.
- [ ] Drive each changed screen with verify-runhall as two people, also at 390 pixels. Attach pictures, and a recording of PR 8. Driven in all of them. The pictures and the recording are not attached.

**Not verified yet.** That follow-ups in the lists of issues help more than they disturb, that seventeen more tools do not make agents choose worse, and that the connected mail tools show the Message-ID. No team has tried the screens.

## Final step · Update and verify documentation

The last checklist of every PR, before it is marked ready.

- [x] Compare the diff and what you saw with all documentation. Search for `CRM`, `sales`, `deal`, `customer`, `contact`, `follow-up`, `project`, `issue`, `passage`, `inbox` and `Trash`.
- [x] PR 1: a section for customers in the [architecture](README.md) and [direction](../DIRECTION.md), `AGENTS.md`, the root README and a new `sales.md` in the feature map of verify-runhall. Bring [BIZ-9](../requirements/business.md#biz-9-browse-companies-and-contacts) in line.
- [x] PRs 2 and 5: Issues, Saved views and Projects in the architecture, [WORK-6 to WORK-11](../requirements/work.md), and `issues.md` and `projects.md` in the feature map.
- [x] PRs 3 and 4: Screens in the architecture and [BIZ-10](../requirements/business.md#biz-10-manage-deals-in-a-sales-table).
- [x] PRs 6 and 7: Inbox and Search in the architecture, the locks in [agent runs](agent-runs.md), BIZ-1, BIZ-2, and `inbox.md` and `agents.md` in the feature map.
- [x] PRs 8 to 10: Projects in the architecture and `projects.md` in the feature map.
- [x] Record what the founder approves in a meeting note, and keep older ones and the wireframes as they are. Acceptance criteria stay Draft until the founder approves them.
- [x] The ten jobs across sales and work are `work-and-sales-jobs.db.test.ts`. With a real model all ten were right in four of five runs, and nine in the other one.
- [ ] Render changed diagrams, run the link check in `pnpm run verify`, replay the changed feature files and attach the results. Open differences block the PR. Done for PR 10, except that the results are not attached.
