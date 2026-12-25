# Automation editors and record tables

24 December 2026 · Design research from public documentation. The [prototype](../PROTOTYPE.md) tests the interaction patterns below with fictional records. No accounts were connected and no live workflow was run.

## When a graph earns its space

A list answers “Which of our automations is failing?” A canvas answers “Why would Cleo email this customer?” A run record answers “What actually happened at 09:00?” Keeping those questions separate makes it easier to change a workflow without mistaking a proposed action for a completed one.

| Reference                                                                                                                                                                                              | What the documentation describes                                                                          | Application in the prototype                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Zapier Workflow Manager](https://docs.zapier.com/zaps/use-the-workflow-manager-to-build-and-view-your-zaps)                                                                                           | Open an individual workflow from the automations list and inspect its logic as a diagram.                 | Automations opens to workflows with trigger, last run and status. Select a row to reach its editor.                                                                                 |
| [Make routers](https://help.make.com/router)                                                                                                                                                           | Conditions direct work along routes, with a fallback for unmatched data. Make also documents route order. | Label both outcomes on the canvas. For outreach, use one exclusive yes/no question. Show the no-send outcome explicitly.                                                            |
| [n8n execution types](https://docs.n8n.io/build/understand-workflows/understand-executions/types-of-executions)                                                                                        | Manual, partial and published executions serve different purposes.                                        | Inspect a step, test an example, then publish the edited version. Current work keeps its original version.                                                                          |
| [n8n test data](https://docs.n8n.io/build/work-with-data/pin-and-mock-data)                                                                                                                            | A saved example can stand in for fresh input during development.                                          | Use the same fictional lead for repeatable comparisons. Simulate all external writes in tests. This is our proposed behavior. A manual run in another editor can have real effects. |
| [n8n workflow executions](https://docs.n8n.io/build/understand-workflows/understand-executions/view-executions-for-a-single-workflow)                                                                  | A workflow has its own execution list. Past input can be copied into an editor for diagnosis.             | Show test and live runs in Run history. A timed-out send leads to a provider check before any retry.                                                                                |
| [Attio tables](https://attio.com/help/reference/managing-your-data/views/create-and-manage-table-views) and [HubSpot saved views](https://knowledge.hubspot.com/records/create-and-manage-saved-views) | Records have attribute columns. Users can narrow a table, save a view and change values.                  | CRM has Companies and Contacts. Sales has Open deals and My deals, with a value sort and inline stage selection. Keep the timeline in the account.                                  |

## A workflow to review

1. **Trigger.** Every weekday at 09:00 Vienna time, query the company’s open sales deals.
2. **Agent.** Cleo uses the workspace record, a deliberately followed conversation and available time slots to prepare a reply. Connecting Gmail alone contributes no messages.
3. **Condition.** Require a qualified deal, an explicit negative booking flag and an explicit negative opt-out flag. An unknown value goes to the fallback. Recheck the latest state before a live send.
4. **Yes.** Send on the original thread, record the provider reference and observe the business outcome separately. A configured review rule can pause its matching action.
5. **No.** Record the reason for skipping. No message goes out. An agent can surface missing information in the inbox if it matters.

A scheduled workflow belongs to the company. Its agent activity is visible in the company thread. A private spinoff never becomes workflow input by implication. Privacy within the workspace cannot conceal a real external write from its recipient.

## What to check with users

Give someone a booked lead, an opted-out lead and a lead with a missing value. Ask which ones get emailed and why. Then ask them to move the trigger by one hour, test the proposed change and find the outcome of yesterday’s run. Observe whether they can distinguish draft, test and live versions without coaching.

For the tables, ask a teammate to find Northstar’s two contacts, open its deal and change its stage. Check whether they can do this without opening the workflow canvas or confusing a CRM update with an email. Freeform graph dragging, arbitrary queries and persistent changes remain outside the scripted prototype.
