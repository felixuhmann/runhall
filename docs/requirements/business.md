# CRM, sales and workflow templates

```mermaid
flowchart LR
  A[CRM table] --> B[Company record]
  B --> G[Sales table]
  G --> H[Open deal]
  H --> I[Related activity]
  J[Automation templates] --> C[Run scheduled or event work]
  C --> D[Observe business result]
  D --> E[Adjust next run] --> C
```

## BIZ-1 Maintain a lightweight CRM

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#biz)

As a relationship owner, I want one timeline per person, company and opportunity so follow-ups have context.

1. A meeting, call or email that someone or an agent logs for a known contact stands in one timeline of the deal and its company, beside owner, stage and next action. One email is there once, also when two mailboxes have it.
2. Two contacts with one domain stay distinct.
3. An external CRM conflict preserves both values and identifies the authoritative record.

## BIZ-2 Follow up on warm leads

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#biz)

As a sales lead, I want inquiries handled through booking so prospects never go cold.

1. A qualified inquiry gets a contextual reply and available slots in the same thread.
2. A booked meeting advances the deal and cancels outstanding nudges.
3. A decline or opt-out stops outreach and records the outcome.

## BIZ-3 Publish from real work

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#biz)

As a marketer, I want a weekly release digest so customers see useful changes.

1. A scheduled run groups shipped changes by customer impact and cites their release records.
2. A reverted change and an internal-only issue stay out of public copy.
3. Track the published URL and responses against the campaign objective.

## BIZ-4 Review strategy

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#biz)

As a founder, I want a weekly comparison of goals and evidence so I focus on tradeoffs.

1. If 8 of 20 demos are booked, show 40% attainment with the source period.
2. Missing data appears as unknown and a changed target shows its effective date.
3. A conflict over resource allocation becomes a decision with alternatives and their assumptions.

## BIZ-5 Close the support loop

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#biz)

As a support lead, I want a reported bug tracked through the fix so the customer hears back.

1. Two reports of the same confirmed defect link to one issue with separate reporters.
2. A merged fix awaiting deployment does not trigger a shipped notice.
3. A verified release produces one relevant response per affected thread.

## BIZ-6 Spot delivery drift

Draft · Later · [Source](../meetings/2026-12-24/decisions.md#biz)

As a project owner, I want promises compared to scope so I can address extra work early.

1. An additional request outside a cited agreement is flagged with the relevant clause.
2. A missing agreement is labeled unknown.
3. A resolved scope change updates the project brief and next client report.

## BIZ-7 Track outstanding invoices

Draft · Later · [Source](../meetings/2026-12-24/decisions.md#biz)

As an operations agent, I want to reconcile unpaid invoices so reminders stop after payment.

1. Show due amount and currency from the accounting source.
2. A partial payment updates the balance before follow-up.
3. A posted full payment cancels the next reminder and records settlement.

## BIZ-8 Onboard a teammate

Draft · Later · [Source](../meetings/2026-12-24/decisions.md#biz)

As a manager, I want a role-specific briefing and checklist so a new hire can act on day one.

1. A join event creates one checklist with active objectives, relevant decisions and introductions.
2. Restricted threads do not appear in the brief.
3. Completion returns a record to the manager without exposing private notes.

## BIZ-9 Browse companies and contacts

Draft · Next · [Source](../meetings/2026-12-28/sales.md#biz)

As a teammate, I want Sales to have a table of companies with a separate contact view.

1. Company rows show relationship, main contact, owner, labels and last contact. I can filter by relationship, owner and label, see only my companies or add a company.
2. Contact rows show name, company, role, email, owner and whether nobody may write to them. Two contacts at Northstar can be opened independently.
3. A record links to related people, deals, projects and open issues. Activity is available inside a record and stays out of the default table.
4. Two contacts with addresses at northstar.example share one company. Adding the address or the domain again opens the record that is there, also from Trash, where I can restore it. An address at a mail provider makes no company.
5. A company takes its contacts to Trash and brings the same ones back within 30 days. A contact who asks for it is deleted at once, also from history.
6. An agent can do all of this except deleting a contact at once. Moving anything to Trash asks first until an editor chooses otherwise.

## BIZ-10 Manage deals in a sales table

Draft · Next · [Source](../meetings/2026-12-28/sales.md#biz)

As a sales lead, I want to scan the pipeline and change a deal without navigating through automation settings.

1. Sales opens to the open deals, on a board by stage or in a table with one row each. Both show stage, value once and monthly, owner, expected close date and next action, which is the open follow-up that is due first. A late one looks late, and a deal without one says so.
2. I can filter to my deals, sort by value or close date and see a total for the visible deals in the same currency. Board and table show the same deals and the same total.
3. I can add a deal, change a stage inline, drag it to another stage or open a record to review the related contact and follow-ups, add one with a title and a day, and finish it there. Editing a stage is separate from initiating an email.
4. When someone else changed the same property first, I see their value and who set it, and mine is not saved.
5. Owners and admins rename, add, order and delete stages and choose the currency. Deleting a stage with deals asks where they go, and none is lost.
6. Owners and admins add fields of the type text, number, date or choice to companies, contacts and deals. They rename, order and delete them, and deleting says first how many records use one, also in Trash. Everyone fills them in, and can filter and order by them. Nobody has to.
7. I can keep a filter, an order and a layout under a name. Everyone opens the same view, and what someone changes in it stays theirs until they update it for all.
8. For any period and owner I see what was won once and each month, the share of deals won, the days to win, where won deals came from, why deals were lost and which open deals are expected when. Each number leads to its deals. New money each month says how many of the won deals bring it. A CSV file has the same numbers.
9. An agent can do all of this but keep views. Changing stages, fields or the currency asks first until an editor chooses otherwise, and works only for someone who may change them.
