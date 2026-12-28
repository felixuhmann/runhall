# Spending

The owner and admins see what everyone used in a month, by person, role, agent, provider and model, and what is left of each budget. Everyone sees the same about themselves behind their picture.

## Sub-features

- `month` shows cost, tokens in and tokens out of one of the last 12 calendar months in UTC, and bars for all of them.
- `filter` narrows it down to a person or a role.
- `roles` adds up everyone who has a role today. Someone with several counts in each.
- `budgets` shows what is left of each provider’s budget this month and of each person’s this week, and sets the one of a person.
- `without-price` keeps tokens whose cost nobody reported beside the cost.
- `device` leaves out what an agent did on a person’s own [device](devices.md). After **Continue on company server** the thread counts from there.
- `own` shows one person only their own usage and budget.

## How to get to it (user POV)

- Choose `Settings` in the sidebar, then `Spending`. Only the owner and admins see that row.
- Choose your initials at the bottom of the sidebar, then `Your usage`. Outside a workspace the menu does not have it.

## Driving it with verify-app

Preconditions:

- Mira owns `Forma Pages` and Ana is a member. `$BRAIN` holds its path.
- `use_model`, `helper` and `ask` are those of [Conversations](conversations.md), and `MODELS` that of [Models](models.md).

- **Use something.** Run `use_model steps-0`, `helper ana` and `ask ana "Does this work?"`. `app see ana "Done after 0 steps"` finds the answer.
- **Roles.** Make the roles `Sales` and `Finance` as in [Roles](roles.md), both with Ana.
- **Open.** Run `app as mira goto "$BRAIN/settings"` and `app as mira click "getByRole('link', { name: 'Spending' })"`. `app see mira "Last 12 months"` finds the page. Ana’s row under **People** has the cost of her question. **Sales** and **Finance** both have it too, **No role** does not, and the total at the top has it once. `app see mira "can add up to more than the total"` finds why.
- **Bars.** Run `app as mira click "getByRole('button', { name: 'Tokens' })"`. The bars change from cost to tokens. With Tab on the chart, the arrow keys go through the months and show their numbers. A month without usage has its name and no bar.
- **Filter.** Run `app as mira click "getByRole('combobox', { name: 'Person or role' })"` and `app as mira click "getByRole('option', { name: 'Mira Klein' })"`. The numbers are hers alone, and the address keeps the choice after `app as mira reload`. Choose `Everyone` again.
- **Another month.** Choose the month before in `Month`. Cost and tokens are of that month. The budgets stay those of today.
- **Budget.** Run `app as mira click "getByRole('button', { name: 'Set budget of Ana Rivera' })"`, `app as mira fill "getByLabel('Weekly budget in US dollars')" "20"` and `app as mira click "getByRole('button', { name: 'Save budget' })"`. `app see mira "of \$20.00 left"` finds what is left in Ana’s row.
- **Without a price.** Run `use_model steps-0-unpriced`, `helper ana` and `ask ana "And this?"`. Under **Models** its row says `25 tokens without a price` and has no amount in dollars. The total cost stays the same.
- **Your usage.** Run `app as ana goto "$BRAIN/inbox"` and `choose ana "Ana Rivera" "Your usage"`. `app see ana "left this week"` finds her budget. The page has her agents and no other person. Without a budget it says `No limit`. When a provider has used its budget, a note names it.
- **Not for Ana.** Run `app as ana goto "$BRAIN/settings/spending"`. `app see ana "This item is unavailable"` finds the refusal, and her settings have no `Spending`.
- **Proof.** Run `app proof mira spending/everyone` and `app proof ana spending/own`.

## Gotchas

- A month is a calendar month and the budget of a person a week. The two do not add up to each other.
- Removing a connection and adding it again gives two providers of one name. The old one says `Removed`.
- Someone who left stays in the table as long as something they used is in the last 12 months.
