# Customers and sales · 28 December 2026

The founder asked for a CRM and sales, with the best-regarded products as the reference and small teams and agencies under 20 people in mind. After seeing the [plan](../../architecture/sales.md) and the [prototype screens](../../../design/Sales.figcraft), the founder approved building them. Where they differ from [24 December](../2026-12-24/decisions.md#biz), these apply. The stories change with the pull request that builds each part.

## BIZ

- **It is a normal CRM and sales system.** It has no AI features of its own. The first plan had some, and the founder rejected them, because the agents of the workspace do that work.
- **An agent can control everything**, as in the rest of Runhall. The usual rules decide what it does by itself and what it asks for.
- **It belongs to issues and projects.** A project can have a customer.
- **Companies, contacts and deals have fields of a team’s own.** The founder added them after a comparison with HubSpot and Salesforce.
- **Email comes through agents** instead of a synchronized mailbox. Doing it without being asked needs schedules, which are a feature of their own.

## Approved with the plan

- One area **Sales** that opens on Deals, instead of CRM and Sales side by side.
- A follow-up is an issue with a deal.
- Closing a deal, merging, importing, changing the settings of Sales and moving to Trash or back ask first, until an editor chooses another rule.
