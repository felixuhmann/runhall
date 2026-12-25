# Teammates

The owner and admins of a team workspace invite people by email, change roles, send password resets and remove people. The owner can hand over ownership. Members see the list and can leave.

## Sub-features

- `invite` emails a link that works for one address.
- `join` lets that person create an account, or sign in, and enter the workspace.
- `resend-revoke` replaces the link of an open invitation and keeps its role, or withdraws it.
- `role` moves someone between member and admin.
- `transfer` makes a teammate the owner. The former owner stays as an admin.
- `remove-leave` ends access right away.
- `filter` narrows the list by role or invitation status.

## How to get to it (user POV)

- Choose `Teammates` in the sidebar of a team workspace, then `Invite teammate` or a person’s name.
- Choose `Invite` on the `Welcome` screen of a new team.
- Open the link in an invitation email.

## Driving it with verify-app

Preconditions:

- Mira is signed in and owns `Forma Studio`. `$TEAM` holds its path from [Workspaces](workspaces.md).
- Sign-ups are by invitation, so joining proves the invitation is enough.
- `$ANA` has no account.

- **Invite.** Run `app as mira goto "$TEAM/teammates/invite"`, `app as mira fill "getByLabel('Work email')" "$ANA"` and `app as mira click "getByRole('button', { name: 'Send invitation' })"`. `app see mira "Invitation sent"` finds the confirmation, and `app mail "$ANA"` prints the email.
- **Send again.** Run `FIRST=$(app link "$ANA")`, `app as mira goto "$TEAM/teammates"` and `app as mira click "getByRole('button', { name: 'Send again' })"`. `app see mira "The earlier link stopped working"` finds the notice. Run `SECOND=$(app link "$ANA" 2)` and `app as ana open "$FIRST"`. `app see ana "This item is unavailable"` finds the refusal.
- **Join.** Run `app as ana goto "$SECOND"`, `app as ana fill "getByLabel('Name')" "Ana Rivera"`, `app as ana fill "getByLabel('Password')" "$PASSWORD"` and `app as ana click "getByRole('button', { name: 'Create account and join' })"`. `app see ana "You are all caught up"` finds the inbox without a second email.
- **A member’s view.** Run `app as ana goto "$TEAM/teammates"`. `app see ana "2 of 20 seats used"` finds the list, and there is no `Invite teammate`. `app as ana goto "$TEAM/teammates/invite"` then shows `Your role does not allow this`.
- **Make admin.** Run `app as mira goto "$TEAM/teammates"`, `app as mira click "getByRole('link', { name: 'Ana Rivera' })"` and `app as mira click "getByRole('button', { name: 'Make admin' })"`. `app see mira "Ana Rivera is now an admin"` finds the notice. Run `app as ana reload`. Ana now sees the invitation form.
- **Revoke.** Invite `$LATE` and withdraw it. Run `LATE=late.$RUN@forma.example`, `app as mira goto "$TEAM/teammates/invite"`, `app as mira fill "getByLabel('Work email')" "$LATE"`, `app as mira click "getByRole('button', { name: 'Send invitation' })"`, `LINK=$(app link "$LATE")`, `app as mira goto "$TEAM/teammates?show=pending"`, `app as mira click "getByRole('button', { name: 'Revoke' })"` and `app as mira click "getByRole('button', { name: 'Revoke invitation' })"`. `app see mira "was revoked"` finds the notice. Run `app as late open "$LINK"`. `app see late "This item is unavailable"` finds the refusal.
- **Transfer.** Run `app as mira goto "$TEAM/teammates"`, `app as mira click "getByRole('link', { name: 'Ana Rivera' })"`, `app as mira click "getByRole('button', { name: 'Transfer ownership' })"` and `app as mira click "getByRole('dialog').getByRole('button', { name: 'Transfer ownership' })"`. `app see mira "Ana Rivera now owns Forma Studio"` finds the notice.
- **Second view.** Run `app as ana goto "$TEAM/settings"`. `app see ana "Ana Rivera"` finds her as `Owner`.
- **Remove.** Ana removes Mira. Run `app as ana goto "$TEAM/teammates"`, `app as ana click "getByRole('link', { name: 'Mira Klein' })"`, `app as ana click "getByRole('button', { name: 'Remove' })"` and `app as ana click "getByRole('button', { name: 'Remove teammate' })"`. `app see ana "1 of 20 seats used"` finds the shorter list.
- **Access ends.** Mira still has the page open. Run `app as mira click "getByRole('link', { name: 'Settings' })"`. `app see mira "This item is unavailable"` finds the refusal.
- **Proof.** Run `app proof ana teammates/list` and `app proof mira teammates/removed`.

## Gotchas

- Invitations end when the person who sent them is removed or stops being an admin.
- Members and unexpired invitations share the 20 seats.
- Someone signed in with a different address sees which address the invitation is for, and `Sign out`. That includes members of the workspace.
- If `Create account and join` is cut off, pressing it again with the same password continues.
- Outside development, one person can send 30 emails an hour to others, and 5 to the same person.
- An address that already has an account chooses `Sign in` on the invitation screen, then `Accept invitation`.
