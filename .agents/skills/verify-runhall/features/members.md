# Members

The owner and admins of a workspace invite people by email, change roles, set weekly budgets, send password resets and remove people. The owner can hand over ownership. Members see the list and can leave.

## Sub-features

- `invite` emails a link that works for one address.
- `join` lets that person create an account, or sign in, and enter the workspace.
- `resend-revoke` replaces the link of an open invitation and keeps its role, or withdraws it.
- `role` moves someone between member and admin.
- `budget` limits what one person may use in a week, with all agents and providers together.
- `transfer` makes a member the owner. The former owner stays as an admin.
- `remove-leave` ends access right away. The question before names the open [issues](issues.md), [projects and objectives](projects.md), [companies and contacts](sales.md) that lose this person.
- `filter` narrows the list by role or invitation status.

## How to get to it (user POV)

- Choose `Settings` in the sidebar, then `Teammates`. `Invite` is at the top, and `…` beside a person has the rest.
- The budget of a person can also be set in the table of people under [`Spending`](spending.md).
- Choose `Invite people` in the menu of the workspace name, or on the `Welcome` screen of a new team.
- Open the link in an invitation email.
- Choose `Leave workspace` in the danger zone, at the end of `General` in the settings. The owner sees why they cannot.

## Driving it with verify-app

Preconditions:

- Mira is signed in and owns `Forma Studio`. `$TEAM` holds its path from [Workspaces](workspaces.md).
- Sign-ups are by invitation, so joining proves the invitation is enough.
- `$ANA` has no account.

- **Invite.** Run `invite mira "$TEAM" "$ANA"`, which waits for the confirmation. `app mail "$ANA"` prints the email.
- **Send again.** Run `FIRST=$(app link "$ANA")`, `app as mira goto "$TEAM/settings/members"` and `choose mira "Actions for $ANA" "Send again"`. `app see mira "The earlier link stopped working"` finds the notice. Run `SECOND=$(app link "$ANA" 2)` and `app as ana open "$FIRST"`. `app see ana "This item is unavailable"` finds the refusal.
- **Join.** Run `app as ana goto "$SECOND"`, `app as ana fill "getByLabel('Name')" "Ana Rivera"`, `app as ana fill "getByLabel('Password')" "$PASSWORD"` and `app as ana click "getByRole('button', { name: 'Create account and join' })"`. `app see ana "You are all caught up"` finds the inbox without a second email.
- **A member’s view.** Run `app as ana goto "$TEAM/settings/members"`. `app see ana "2 of 20 seats used"` finds the list, without `Invite` and without a menu beside anyone.
- **Make admin.** Run `app as mira goto "$TEAM/settings/members"` and `choose mira "Actions for Ana Rivera" "Make admin"`. `app see mira "Ana Rivera is now an admin"` finds the notice. Run `app as ana reload`. Ana now sees `Invite`.
- **Budget.** Run `set_weekly_budget mira "$TEAM" "Ana Rivera" "0"`. `app see mira "Enter an amount above zero"` finds the refusal. Do it again with `"20"`. `app see mira "The budget of Ana Rivera is saved"` finds the result. Open **Set budget** again. It shows 20, what Ana used this week and `Count in`, which switches to tokens and empties the amount. Mira finds **Set budget** in her own menu too. As an admin, Ana has it for everyone. [Models](models.md) covers what happens when it is used up. Run `set_weekly_budget mira "$TEAM" "Ana Rivera" ""` to end it.
- **Revoke.** Invite `$LATE` and withdraw it. Run `LATE=late.$RUN@forma.example`, `invite mira "$TEAM" "$LATE"`, `LINK=$(app link "$LATE")`, `app as mira goto "$TEAM/settings/members?show=pending"`, `choose mira "Actions for $LATE" "Revoke"` and `confirm mira "Revoke invitation"`. `app see mira "was revoked"` finds the notice. Run `app as late open "$LINK"`. `app see late "This item is unavailable"` finds the refusal.
- **Transfer.** Run `app as mira goto "$TEAM/settings/members"`, `choose mira "Actions for Ana Rivera" "Transfer ownership"` and `confirm mira "Transfer ownership"`. `app see mira "Ana Rivera now owns Forma Studio"` finds the notice.
- **Second view.** Run `app as ana goto "$TEAM/settings"`. `app see ana "Owned by Ana Rivera"` finds her.
- **Remove.** Ana removes Mira. Run `app as ana goto "$TEAM/settings/members"`, `choose ana "Actions for Mira Klein" "Remove"` and `confirm ana "Remove member"`. `app see ana "1 of 20 seats used"` finds the shorter list.
- **Access ends.** Mira still has the page open. Run `app as mira click "getByRole('link', { name: 'General' })"`. `app see mira "This item is unavailable"` finds the refusal.
- **Proof.** Run `app proof ana members/list` and `app proof mira members/removed`.

## Gotchas

- A budget ends when its person leaves. An invitation has no menu entry for one.
- Invitations end when the person who sent them is removed or stops being an admin.
- Members and unexpired invitations share the 20 seats.
- Someone signed in with a different address sees which address the invitation is for, and `Sign out`. That includes members of the workspace.
- If `Create account and join` is cut off, pressing it again with the same password continues.
- Outside development, one person can send 30 emails an hour to others, and 5 to the same person.
- An address that already has an account chooses `Sign in` on the invitation screen, then `Accept invitation`.
