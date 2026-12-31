# Runhall verification map

This folder is the maintained source for checking what people can do in Runhall. Read this page, then follow the file for the feature.

## Baseline

Run these in one shell, from the repository root, after `app up` and a clean `app doctor`.

```sh
app() { node scripts/verify/app.ts "$@"; }
RUN=$(date +%s)
MIRA=mira.$RUN@forma.example ANA=ana.$RUN@forma.example SAM=sam.$RUN@forma.example
PASSWORD="a long enough password"

sign_up() { # person, full name, address
  app as "$1" open /sign-up
  app as "$1" fill "getByLabel('Name')" "$2"
  app as "$1" fill "getByLabel('Email')" "$3"
  app as "$1" fill "getByLabel('Password')" "$PASSWORD"
  app as "$1" click "getByRole('button', { name: 'Create account' })"
  app as "$1" goto "$(app link "$3")"
  app as "$1" click "getByRole('link', { name: 'Sign in' })"
  sign_in "$1" "$3"
}
sign_in() { # person, address, on the sign-in screen
  app as "$1" fill "getByLabel('Email')" "$2"
  app as "$1" fill "getByLabel('Password')" "$PASSWORD"
  app as "$1" click "getByRole('button', { name: 'Sign in' })"
}
create_workspace() { # person, name
  app as "$1" goto /workspaces/new
  app as "$1" fill "getByLabel('Name')" "$2"
  app as "$1" click "getByRole('button', { name: 'Create workspace' })"
}
choose() { # person, name of the menu, what to choose from it
  app as "$1" click "getByRole('button', { name: '$2', exact: true })"
  app as "$1" click "getByRole('menuitem', { name: '$3', exact: true })"
}
confirm() { # person, the button that goes ahead
  app as "$1" click "getByRole('alertdialog').getByRole('button', { name: '$2' })"
}
set_budget() { # person on the Models screen, provider, US dollars, or "" for no limit
  app as "$1" click "getByRole('button', { name: 'Set budget of $2' })"
  app as "$1" fill "getByLabel('Monthly budget in US dollars')" "$3"
  app as "$1" click "getByRole('button', { name: 'Save budget' })"
}
set_weekly_budget() { # person, path of the workspace, for whom, US dollars, or "" for no limit
  app as "$1" goto "$2/settings/members"
  choose "$1" "Actions for $3" "Set budget"
  app as "$1" fill "getByLabel('Weekly budget in US dollars')" "$4"
  app as "$1" click "getByRole('button', { name: 'Save budget' })"
}
invite() { # person, path of the workspace, address
  app as "$1" goto "$2/settings/members?invite=true"
  app as "$1" fill "getByLabel('Email')" "$3"
  app as "$1" click "getByRole('button', { name: 'Send invitation' })"
  app see "$1" "Invitation sent to $3"
}
find_page() { # person, words
  app as "$1" press ControlOrMeta+k
  app as "$1" fill "getByPlaceholder('Search pages, issues, projects, sales, routines and threads, or go to…')" "$2"
}
workspace_of() { # person, prints /w/<id> for the open workspace
  app as "$1" --raw eval "location.pathname.split('/').slice(0, 3).join('/')" | tr -d '"'
}
```

Mira is always the first person, so she is the admin of the installation. Every other new account needs an invitation or [open sign-ups](installation.md).

## Conventions

- Run the features in the order below. Each one starts where the last ended.
- Commands are literal. Keep the quotes.
- After a command that changes something, wait for its result with `app see` before the next one.
- Results of an action appear in the bottom corner for a few seconds. Look for them right away.
- Every person needs their own browser. Two tabs of one person share a sign-in.

## Proof and skips

- Save proof under the feature’s name, such as `app proof ana teammates/joined`.
- A change needs proof from a second view, such as another person’s browser or a reload.
- If you could not reach a path, report the command you tried and what was missing. Never report it as checked through another path.

## Shape of a feature file

An H1 and one paragraph on what a person can do, then exactly these sections: `Sub-features`, `How to get to it (user POV)`, `Driving it with verify-app` and `Gotchas`. Describe what people see and do, not how the code works.

## Features

1. [Installation](installation.md) covers the first admin, invitation-only sign-ups and opening them.
2. [Accounts](accounts.md) covers signing up, confirming an address, signing in and out, and password resets.
3. [Workspaces](workspaces.md) covers creating, switching and editing them, and keeping them apart.
4. [Members](members.md) covers invitations, joining, roles, weekly budgets, ownership, leaving and removal.
5. [Pages](pages.md) covers writing, linking, restricting, searching, deleting and restoring pages, and two people editing one.
6. [Roles](roles.md) covers grouping people by what they can read, and opening pages to them.
7. [Models](models.md) covers connecting, testing, picking and removing the models that answer questions, and a monthly budget for each provider.
8. [Conversations](conversations.md) covers asking an agent a question, leaving and returning, adding a message, stopping, continuing, what it used, and who can see it.
9. [Agents](agents.md) covers making an agent, talking to it, sharing and updating it, its versions, choosing a person or agent with `@`, following and stopping tasks, and deleting it.
10. [Inbox](inbox.md) covers deciding what waits in the threads someone owns, one entry after another, news of flagged results, paused work, issues, deals and companies, and browser notifications.
11. [Routines](routines.md) covers asking an agent for something regular, runs that begin by themselves, the page with every routine and what needs attention, one routine with all its runs, pausing, running at once, changing, links to it, its search and its Trash.
12. [Skills](skills.md) covers writing, uploading and installing skills, switching them on, starting them with `/`, their versions and updates, and archiving them.
13. [Connections](connections.md) covers MCP servers, plugins, accounts and the tools of an agent.
14. [Issues](issues.md) covers adding issues, changing their properties and text, two people changing one, their lists, links and Trash, and what happens when an assignee leaves.
15. [Projects](projects.md) covers making a project with its home page, planning it with milestones and links, its issues and progress, updates with health, objectives, and its Trash.
16. [Sales](sales.md) covers companies and contacts with one company for each domain, deals on a board and in a table, their stages and currency, follow-ups by due day, winning with a project, losing, reopening and renewals, reports, saved views of deals, the properties, lists and links of all three, the projects and issues of a company, comments, calls, meetings and emails with the last contact, their Trash, deleting a contact at once, links to them in text, finding them in the search, what agents do with them, and agents that work on a deal or a company.
17. [Computers](computers.md) covers sending files to an agent, downloading them, the computer of an agent, its commands, the files it attaches, watching its screen, taking over and teaching a task.
18. [Spending](spending.md) covers what everyone used in a month, by person and role, and what one person finds about themselves behind their picture.
19. [Your devices](devices.md) covers connecting your own computer with a code, seeing whether it is online and disconnecting it.
