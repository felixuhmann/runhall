# Ask

A member asks a question and watches Ask search and read the pages they can open. The answer links the pages it used. The work goes on when they leave, and only they can see it.

## Sub-features

- `no-model` tells the owner to choose a model and everyone else who can.
- `answer` shows each search and page while it happens, then the answer with links.
- `leave` goes on without a browser. The same address shows the same steps again.
- `stop` ends the work and keeps the text so far.
- `paused` says why it could not go on, and keeps what it found.
- `access` never finds a page that the person who asks cannot read.
- `own` hides a question from everyone else, the workspace owner included.
- `worker` finishes the answer after the process that worked on it was replaced.

## How to get to it (user POV)

- Choose `Ask` in the sidebar. Enter sends the question.
- After `Ask` the question has an address of its own. There is no list of questions yet.

## Driving it with verify-app

Preconditions:

- Mira owns the workspace at `$BRAIN` and Ana is a member. Everyone can read `Launch plan`, with a text that says the launch moved. Only Mira can read a page with the word `consulting` in it. No models are connected, as [Models](models.md) leaves them, and `$MODELS` holds their address.
- These helpers run in the same shell.

```sh
ask() { # person, question
  app as "$1" goto "$BRAIN/brain/ask"
  app as "$1" fill "getByLabel('Question')" "$2"
  app as "$1" click "getByRole('button', { name: 'Ask', exact: true })"
}
use_model() { # model, for Mira
  app as mira goto "$BRAIN/settings/models"
  app as mira click "getByRole('button', { name: 'Add connection' })"
  app as mira fill "getByLabel('Name', { exact: true })" "$1"
  app as mira fill "getByLabel('Address')" "$MODELS"
  app as mira fill "getByLabel('Model 1', { exact: true })" "$1"
  app as mira click "getByRole('button', { name: 'Test and save' })"
  app see mira "passed its test"
  app as mira click "getByLabel('Model for Ask')"
  app as mira click "getByRole('option', { name: '$1 · $1', exact: true })"
  app see mira "Ask now uses $1"
}
address_of() { app as "$1" --raw eval "location.pathname" | tr -d '"'; }
```

- **No model.** Run `ask ana "Why did the launch move?"`. `app see ana "owns this workspace and can choose one"` finds the reason, and the question is still there. Run `ask mira "Why?"`. `app see mira "Choose one in Models"` finds the link.
- **Answer.** Run `use_model researcher` and `ask ana "Why did the launch move?"`. `app see ana "What Ask looked at"` and `app see ana "The launch moved"` find the steps and the answer. Run `app as ana click "getByText('What Ask looked at')"`. `app see ana "Searched for “launch” · 1 page"` finds the search. Run `app as ana click "getByRole('region', { name: 'Answer' }).getByRole('link', { name: 'Launch plan' })"`. `app see ana "Edited by"` finds the page.
- **Access.** Run `ask ana "What does consulting cost?"`. `app see ana "The pages do not say"` finds the answer. After `ask mira "What does consulting cost?"`, `app see mira "Consulting costs"` finds the text of the restricted page.
- **Leave and return.** Run `use_model slow-researcher`, `ask ana "Why did the launch move?"`, `app see ana "Thought 3."`, `HERE=$(address_of ana)` and `app as ana close`. Wait ten seconds and run `app as ana open "$HERE"`. `app see ana "Email"` finds the sign-in screen, because closing the browser forgets the session. Sign in with `sign_in ana "$ANA"`. `app see ana "The launch moved"` finds the finished answer.
- **Only hers.** Run `app as mira goto "$HERE"`. `app see mira "This item is unavailable"` finds the refusal.
- **Stop.** Run `ask ana "Why did the launch move?"`, `app see ana "Thought 3."` and `app as ana click "getByRole('button', { name: 'Stop' })"`. `app see ana "You stopped this"` finds the result. After `app as ana reload`, the text so far and the same words are there.
- **Replaced worker.** Run `ask ana "Why did the launch move?"`, `app see ana "Thought 3."` and `touch apps/api/src/worker.ts`, which restarts the worker. `grep -c "Worker ready" .local/verify/app.log` counts one more. Run `app see ana "The launch moved"` after fifteen seconds. It finds the answer. `pnpm run test:crashes` kills workers without a warning.
- **Paused.** Run `use_model quotes-and-fails` and `ask ana "Why did the launch move?"`. `app see ana "The model did not finish"` finds the reason.
- **Nothing in the log.** `grep -iE "consulting|did the launch" .local/verify/app.log` finds nothing.
- **Proof.** Run `app proof ana ask/answer` after the answer, `app proof ana ask/working` while text arrives, `app proof ana ask/stopped`, `app proof ana ask/paused` and `app proof mira ask/refused`.

## Gotchas

- The scripted models search for the longest word of a question. A real model chooses its own words.
- `slow-researcher` writes for about eight seconds after it has read a page.
- A worker that is told to stop hands its work over at once. After one is killed, another notices within about fifteen seconds. Only `touch` starts a new one here.
- Steps fold up when the work ends. Choose `What Ask looked at` to open them.
