# Ask

A member asks a question and watches Ask search and read the pages they can open. The answer links the pages it used. The work goes on when they leave, and only they can see it.

## Sub-features

- `no-model` tells the owner to choose a model and everyone else who can.
- `answer` shows each search and page while it happens, then the answer with links.
- `model` shows the model a new thread will use, the default at first. Anyone can pick another one from any connection. The thread keeps it after the default changes.
- `model-removed` says when the model of a thread was removed and asks for another one before the next follow-up or `Continue`.
- `leave` goes on without a browser. The same address shows the same steps again.
- `stop` ends the work and keeps the text so far.
- `paused` says why it could not go on, and keeps what it found. `Continue` goes on from there, with a message or without.
- `message` adds something while Ask works. The next step takes it into account.
- `long` summarizes earlier steps for the model. Every step stays on the screen, with where each summary took over.
- `retrying` says that the model is not answering and tries again.
- `skill` starts a [skill](skills.md) with `/`.
- `follow-up` asks the next question in the same conversation, with what came before.
- `list` shows a person their own conversations in the sidebar, the latest first, and marks those that are working or paused. They can be renamed, snoozed and settled like the [threads of an agent](agents.md).
- `used` shows what the question cost, or its tokens when the endpoint reports no charge.
- `access` never finds a page that the person who asks cannot read.
- `own` hides a question from everyone else, the workspace owner included.
- `worker` finishes the answer after the process that worked on it was replaced.

## How to get to it (user POV)

- Choose `Ask` in the sidebar. Enter sends the question.
- The model is at the bottom left of the box. With more than one model it opens a picker: connections on the left with their model counts, or in a row on a phone, models on the right, and a search above both. The box names the connection too once there are several. Arrow keys move through models, Left goes to the connections and Right comes back.
- After `Ask` the conversation has an address of its own. The sidebar lists it under `Active`, and `New question` above that starts another.

## Driving it with verify-app

Preconditions:

- Mira owns the workspace at `$BRAIN` and Ana is a member. Everyone can read `Launch plan`, with a text that says the launch moved. Only Mira can read a page with the word `consulting` in it. No models are connected, as [Models](models.md) leaves them, and `$MODELS` holds their address.
- These helpers run in the same shell.

```sh
ask() { # person, question
  app as "$1" goto "$BRAIN/brain/ask"
  app as "$1" fill "getByLabel('Question')" "$2"
  app as "$1" click "getByRole('button', { name: 'Send' })"
}
steps() { # person, opens the latest line that says what Ask did
  app as "$1" click "getByRole('button', { name: /^(Thinking|Searching|Writing|Searched (once|[0-9]+ times)|Read [0-9]+ page)/ }).last()"
}
use_model() { # model, for Mira
  app as mira goto "$BRAIN/settings/models"
  app as mira click "getByRole('button', { name: 'Add connection' })"
  app as mira fill "getByLabel('Name', { exact: true })" "$1"
  app as mira fill "getByLabel('Endpoint')" "$MODELS"
  app as mira click "getByRole('dialog').getByRole('button', { name: 'Add connection' })"
  app as mira fill "getByRole('combobox', { name: 'Models' })" "$1"
  app as mira click "getByRole('option', { name: '$1' }).first()"
  app see mira "passed its test"
  app as mira click "getByLabel('Default model')"
  app as mira click "getByRole('option', { name: '$1 · $1', exact: true })"
  app see mira "New threads now start on $1"
}
address_of() { app as "$1" --raw eval "location.pathname" | tr -d '"'; }
```

- **No model.** Run `ask ana "Why did the launch move?"`. `app see ana "owns this workspace and can choose one"` finds the reason, and the question is still there. Run `ask mira "Why?"`. `app see mira "Choose one in Models"` finds the link.
- **Answer.** Run `use_model researcher` and `ask ana "Why did the launch move?"`. `app see ana "Searched once and read 1 page"` and `app see ana "The launch moved"` find what it did and the answer. Run `steps ana`. `app see ana "Searched for “launch” · 1 page"` finds the search. Run `app as ana click "getByRole('button', { name: 'Searched for' })"`. A list with the page and a few of its words opens below. Run `app as ana click "getByRole('region', { name: 'Answer' }).getByRole('link', { name: 'Launch plan' })"`. `app see ana "Edited by"` finds the page.
- **Pick a model.** With `researcher` and `steps-0` connected and `researcher` the default, run `app as ana goto "$BRAIN/brain/ask"`. The box says `researcher` and its connection, because there are two. Run `app as ana click "getByRole('button', { name: /researcher/ })"`, `app as ana fill "getByPlaceholder('Search models')" "steps"` and `app as ana press Enter`. The box says `steps-0` and its connection. After `app as ana fill "getByLabel('Question')" "Which one?"` and `app as ana press Enter`, `app see ana "Done after 0 steps"` finds its answer. Pick another default as Mira. The thread still says `steps-0` after a reload.
- **Model removed.** Remove `steps-0` as Mira with the bin beside it. After `app as ana reload`, `app see ana "The model of this thread was removed"` finds the notice. An open window learns it when it sends, and keeps the text. Pick `researcher` in the box, send again, and the answer comes from it.
- **Access.** Run `ask ana "What does consulting cost?"`. `app see ana "The pages do not say"` finds the answer. After `ask mira "What does consulting cost?"`, `app see mira "Consulting costs"` finds the text of the restricted page.
- **Leave and return.** Run `use_model slow-researcher`, `ask ana "Why did the launch move?"`, `app see ana "Thought 3."`, `HERE=$(address_of ana)` and `app as ana close`. Wait ten seconds and run `app as ana open "$HERE"`. `app see ana "Email"` finds the sign-in screen, because closing the browser forgets the session. Sign in with `sign_in ana "$ANA"`. `app see ana "The launch moved"` finds the finished answer.
- **Only hers.** Run `app as mira goto "$HERE"`. `app see mira "This item is unavailable"` finds the refusal.
- **Stop.** Run `ask ana "Why did the launch move?"`, `app see ana "Thought 3."` and `app as ana click "getByRole('button', { name: 'Stop' })"`. `app see ana "Stopped"` finds the result. After `app as ana reload`, the text so far and the same words are there.
- **Replaced worker.** Run `ask ana "Why did the launch move?"`, `app see ana "Thought 3."` and `touch apps/api/src/worker.ts`, which restarts the worker. `grep -c "Worker ready" .local/verify/app.log` counts one more. Run `app see ana "The launch moved"` after fifteen seconds. It finds the answer. `pnpm run test:crashes` kills workers without a warning.
- **Paused.** Run `use_model quotes-and-fails` and `ask ana "Why did the launch move?"`. `app see ana "The model did not finish"` finds the reason.
- **Message.** Run `use_model steps-4-every-2000`, `ask ana "What is long?"`, `steps ana` and `app see ana "Searched for “step 1”"`. Run `app as ana fill "getByLabel('Message')" "Only this year"` and `app as ana click "getByRole('button', { name: 'Send' })"`. The message stands between the work before and after it. `app see ana "Done after 4 steps"` finds the answer and `app see ana "Used $0.000625"` what it cost.
- **Continue.** Run `use_model repeats` and `ask ana "What is long?"`. `app see ana "It did the same thing 20 times"` finds the reason with the search it repeated. Run `use_model steps-2-unpriced`, remove `repeats` with the bin beside it, pick `steps-2-unpriced` in Ana's box and run `app as ana click "getByRole('button', { name: 'Continue' })"`. A thread keeps its model, so a new default alone does not change where it continues. `app see ana "You continued"` and `app see ana "Done after 2 steps"` find the rest. [Models](models.md) has the budget.
- **Long.** Run `use_model notes-40-within-1200`, `ask ana "What do the notes say?"` and `app see ana "Done after 40 notes"`. Run `steps ana`. It lists 40 searches and `worked with a summary of the first` between them. Choose that line to read the summary.
- **Retrying.** Run `use_model refuses-429-for-60` and `ask ana "Will it answer?"`. `app see ana "Trying again"` finds the reason. Stop ends the wait.
- **Follow-up.** Run `use_model researcher` and `ask ana "Why did the launch move?"`. After `app see ana "The launch moved"`, run `app as ana fill "getByLabel('Message')" "Is anything written about consulting?"` and `app as ana click "getByRole('button', { name: 'Send' })"`. `app see ana "The pages do not say"` finds the second answer, and the first question is still above it.
- **List.** Run `app as ana click "getByRole('link', { name: 'New question' })"`. The sidebar has `Why did the launch move?` on top. Choose it to return. After `app as mira goto "$BRAIN/brain/ask"`, the list has none of Ana's questions.
- **Nothing in the log.** `grep -iE "consulting|did the launch|only this year" .local/verify/app.log` finds nothing.
- **Proof.** Run `app proof ana ask/picker` with the picker open on a phone and on a desktop, in light and dark, `app proof ana ask/model-removed`, `app proof ana ask/answer` after the answer, `app proof ana ask/working` while text arrives, `app proof ana ask/stopped`, `app proof ana ask/paused`, `app proof ana ask/continued`, `app proof ana ask/summary`, `app proof ana ask/retrying` and `app proof mira ask/refused`.

## Gotchas

- The scripted models search for the longest word of a question. A real model chooses its own words.
- `slow-researcher` writes for about four seconds after it has read a page.
- A worker that is told to stop hands its work over at once. After one is killed, another notices within about fifteen seconds. Only `touch` starts a new one here.
- `steps-N`, `notes-N-within-W` and `refuses-S` take any numbers. `steps-N` counts its earlier replies, so it goes on where a run paused.
- `use_model` finds two options when a connection with that model exists. Remove it first.
- `use_model` changes the default, which only new threads use. An open thread keeps its model until that model is removed.
- The picker is only a label when there is one model in the workspace.
- What Ask did is one line, folded up from the start. The line says what happens now, and afterwards what it did.
- Send is off while the box is empty. While Ask works, Stop stands next to it.
