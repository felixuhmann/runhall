# Accounts

A person creates an account with an email address and password, confirms the address through an emailed link, signs in and out, and can choose a new password from an emailed link.

## Sub-features

- `confirm` blocks sign-in until the address is confirmed.
- `resend` sends another confirmation link.
- `sign-in` accepts the right password and gives one answer for any wrong pair.
- `sign-out` ends the session in every tab.
- `reset` changes the password once per link and ends every other session.
- `taken` never reveals that an address has an account.
- `sign-up-twice` lets the inbox choose the password when someone signs up again before confirming.
- `other-account` says who is signed in when a link belongs to someone else.
- `windows` moves every window of a browser to the account that signs in or out.

## How to get to it (user POV)

- Open `/sign-in`, then choose `Create an account` when sign-ups are open or the installation is new.
- Choose `Forgot your password?` on the sign-in screen.
- Open the link in a confirmation or reset email.
- Choose your initials at the bottom of the sidebar, or at the top of the account screens, then `Sign out`. Inside a workspace the same menu has [`Your usage`](spending.md) and [`Your devices`](devices.md).

## Driving it with verify-app

Preconditions:

- Mira runs the installation and is signed in on `Installation`, where [Installation](installation.md) ends. Sign-ups are by invitation.
- `LEA=lea.$RUN@forma.example` has never been used.

- **Let people sign up.** Run `SERVER=$(app as mira --raw eval "location.pathname" | tr -d '"')`, `app as mira click "getByRole('switch')"` and `confirm mira "Open sign-ups"`. `app see mira "Anyone who can open this address can create an account."` finds the new state.
- **Unconfirmed.** Create an account and try to sign in without the email. Run `app as lea open /sign-up`, `app as lea fill "getByLabel('Name')" "Lea Brandt"`, `app as lea fill "getByLabel('Email')" "$LEA"`, `app as lea fill "getByLabel('Password')" "$PASSWORD"`, `app as lea click "getByRole('button', { name: 'Create account' })"`, `app see lea "Confirm your email"`, `app as lea goto /sign-in` and `sign_in lea "$LEA"`. `app see lea "Confirm your email address first"` finds the refusal.
- **New link.** Run `app as lea click "getByRole('button', { name: 'Send a new link' })"`. `app see lea "We sent a new link"` finds the notice, and `app mail "$LEA" 2` prints the second email.
- **Confirm.** Open the link. Run `app as lea goto "$(app link "$LEA" 2)"`. `app see lea "Email confirmed"` finds the heading. Nobody is signed in yet.
- **Wrong password.** Run `app as lea goto /sign-in`, `app as lea fill "getByLabel('Email')" "$LEA"`, `app as lea fill "getByLabel('Password')" "not the password"` and `app as lea click "getByRole('button', { name: 'Sign in' })"`. `app see lea "The email or password is wrong"` finds the error. An address without an account gives the same one.
- **Sign in.** Run `sign_in lea "$LEA"`. `app see lea "Create workspace"` finds the first screen.
- **Taken address.** Sign up with Lea’s address in another browser. Run `app as guest open /sign-up`, `app as guest fill "getByLabel('Name')" "Someone Else"`, `app as guest fill "getByLabel('Email')" "$LEA"`, `app as guest fill "getByLabel('Password')" "$PASSWORD"` and `app as guest click "getByRole('button', { name: 'Create account' })"`. `app see guest "Confirm your email"` finds the usual answer, and `app mail "$LEA" 3` prints an email that says the account already exists.
- **Ask for a reset.** Run `app as guest goto /forgot-password`, `app as guest fill "getByLabel('Email')" "$LEA"` and `app as guest click "getByRole('button', { name: 'Send link' })"`. `app see guest "we sent a link"` finds the notice.
- **Reset.** Run `RESET=$(app link "$LEA" 4)`, `app as guest goto "$RESET"`, `app as guest fill "getByLabel('New password')" "another long password"` and `app as guest click "getByRole('button', { name: 'Save password' })"`. `app see guest "Your password is changed"` finds the notice.
- **Other sessions end.** Lea was signed in elsewhere. Run `app as lea reload`. `app see lea "Forgot your password"` finds the sign-in screen.
- **The link is used up.** Run `app as guest goto "$RESET"`, `app as guest fill "getByLabel('New password')" "a third long password"` and `app as guest click "getByRole('button', { name: 'Save password' })"`. `app see guest "This link does not work"` finds the refusal.
- **Sign up twice.** Run `TWICE=twice.$RUN@forma.example`. Sign up with it in a new browser, twice. Run `app as twice open /sign-up`, `app as twice fill "getByLabel('Name')" "Tia Wong"`, `app as twice fill "getByLabel('Email')" "$TWICE"`, `app as twice fill "getByLabel('Password')" "$PASSWORD"`, `app as twice click "getByRole('button', { name: 'Create account' })"` and `app see twice "Confirm your email"`, then the same commands again with `goto` in place of `open`. `app mail "$TWICE" 2` prints `Finish creating your Runhall account`.
- **Someone else’s link.** Mira opens it while signed in. Run `app as mira goto "$(app link "$TWICE" 2)"`, `app as mira fill "getByLabel('New password')" "$PASSWORD"` and `app as mira click "getByRole('button', { name: 'Save password' })"`. `app see mira "You are signed in as"` finds Mira’s address. Return with `app as mira goto "$SERVER"`. The new account works. Run `app as twice goto /sign-in` and `sign_in twice "$TWICE"`. `app see twice "Create workspace"` finds the first screen.
- **Close sign-ups.** Run `app as mira click "getByRole('switch')"`. `app see mira "Only people invited to a workspace"` finds the setting.
- **Sign out everywhere.** Open a second tab for Mira and sign out in it. Run `app as mira tab-new /workspaces`, `choose mira "Mira Klein" "Sign out"` and `app as mira tab-select 0`. `app see mira "Forgot your password"` finds the sign-in screen in the first tab. Sign her in again with `sign_in mira "$MIRA"`, and the second tab follows.
- **Proof.** Run `app proof guest accounts/used-link` and `app proof lea accounts/session-ended`.

## Gotchas

- Outside development, sign-in and email requests are rate limited. `Too many attempts` means wait a minute. It is not a wrong password.
- Signing up, a failed sign-in and a reset request take half a second on purpose.
- The confirmation link never signs anyone in. That is a decision, not a bug.
- An address field that came from an invitation cannot be edited.
