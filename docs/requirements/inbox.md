# Decision inbox

```mermaid
flowchart LR
  A[Agent thread] --> B{Needs human input?}
  B -->|No| C[Continue work and record results]
  C -->|Flag as worth reading| N[Send information to owners]
  B -->|Yes| D[Open request in thread]
  D --> E[Inboxes of all current owners]
  E -->|Later| F[Deferred request]
  F -->|Due or signal| E
  D -->|Answer in thread| G[Resolve current request once]
  E -->|Answer from inbox| G
  G --> H[Deliver answer once to the relevant work]
```

## DEC-1 See what deserves attention

Draft · First · [Source](../meetings/2026-12-25/decisions.md#dec)

As a teammate, I want one inbox of agent questions, decisions, noteworthy results and what concerns me on issues so I can unblock work without monitoring every conversation.

1. An agent asking a question or for permission in a thread creates an open request in that conversation. Each current owner sees it in their workspace inbox, and so does a person the agent names. A request from a task goes to the owners of the thread where the person asked. Start with the human who opened the thread or the designated owner of the recurring automation that opened it.
2. Open the oldest request, or the newest unread notice when only notices remain. List the others beside it under Waiting for you and News. On a phone show one at a time. Show the agent, the request and the relevant action, such as choosing an option, answering in own words or allowing exactly this call. After a decision open the next one and say how many are left.
3. Updates to a request keep its position. A routine progress message or receipt creates no decision by itself. Include results the agent flags as worth reading, work that is paused, with its reason, and news of [issues](work.md). The count in the rail covers only what waits. Show the empty state and access to the brain only when neither requests nor notices remain.
4. Open thread leads to the original request. A restricted agent, private thread or inaccessible citation cannot disclose content through the card, queue or history.
5. A person can turn on browser notifications for new requests with a click. Each request notifies once while Runhall is open, not when they already look at it, and shows the agent and the workspace but nothing from the request.
6. Whoever is assigned an issue or mentioned in a comment has it in News. Whoever follows the issue also hears of other comments and of closing. Nobody hears of what they did themselves, and changing a comment is no news. Creating an issue, being assigned, commenting and being mentioned begin to follow it, and Following ends that.

## DEC-2 Steer the work

Draft · First · [Source](../meetings/2026-12-24/decisions.md#dec)

As a thread owner, I want to change a prepared action in plain language so I can shape the result.

1. “Offer Tuesday instead” updates the draft, time and affected invitation before execution.
2. The changed version retains the original context and shows what changed.
3. A failed revision keeps the last good version and my instruction.
4. A prepared reply offers Send and Later. Show the effective From address in the inbox and origin thread. Transferring ownership or changing responders preserves the shared sender. A changed or revoked connection invalidates stale send actions. Editing and saving a draft leave the request open.

## DEC-3 Act from the keyboard

Draft · First · [Source](../meetings/2026-12-25/decisions.md#dec)

As a keyboard user, I want to execute a prepared choice and move on.

1. With explicit shortcut mode active and the decision focused, Tab invokes the labeled action once and moves to the next unresolved item.
2. While editing, navigating normally or holding a repeating key, Tab never triggers an action.
3. Offer a visible equivalent for each shortcut. Type to suggest an edit or hold Space to dictate. Enter previews the revision. It never sends it. On a focused reply, Tab sends, ⌘ L opens Later and ↓ opens the queue. Esc can cancel an edit. Reserved system shortcuts always have a pointer alternative.

## DEC-4 Resolve once across teammates

Draft · First · [Source](../meetings/2026-12-25/decisions.md#dec)

As a co-owner, I want to answer while a colleague is away so the agent can continue without waiting for both of us.

1. Mira and Ana own the same shared thread. Both see its open question. The first valid answer accepted from either inbox or the thread closes that question for every owner, including while the thread is snoozed. Preserve unrelated questions.
2. If both answer concurrently, accept one response for that revision. Show the other person who answered and what was decided. Reconnecting, refreshing or submitting an old draft cannot reopen it or repeat the action.
3. Record the responder, revision and time in the thread and History. Deliver one answer to the waiting workflow. If an external effect is uncertain, reconcile before retrying.
4. Check current access and execution rights at submission. Everyone who can write in the thread may decide, and only its owners and a person the agent named are told. An answer must never trigger use of a colleague’s subscription. See [personal runs](providers.md#model-3-use-a-personal-client).
5. If Mira starts a shared draft and Jay chooses Send, the receipt identifies Jay as responder and the configured company address as sender. A draft prepared under Mira’s personal Gmail cannot be executed from a shared thread. Recreate it under a [shared connection](integrations.md#link-11-set-default-connections-for-shared-work) before offering Send.

## DEC-5 Wait for a signal

Draft · Next · [Source](../meetings/2026-12-25/decisions.md#dec)

As a thread owner, I want to defer a request until a time or event so I can respond when I have the information.

1. A choice deferred until a reply stays out of the active queue and reappears once on that thread’s next reply.
2. Later snoozes the thread where the person asked for everyone in it and keeps the request open there. All its entries leave every inbox. Answering in the thread ends the snooze. Reassigning responsibility updates ownership of the entire eligible thread through [AGENT-10](agents.md#agent-10-transfer-responsibility-for-a-thread).
3. At the chosen time the entries are back in the place their age gives them. Until then the thread stands under Snoozed in the sidebar.

## DEC-6 Learn what matters to me

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#dec)

As an operator, I want to tell an agent why a card helped or interrupted me so it can improve future recommendations.

1. I can explain “only surface renewals when churn risk changes” from the original card and inspect the resulting preference.
2. A later unchanged renewal stays in history. If the risk changes, an agent can ask the thread owners for a decision. A preference cannot silently discard an open request.
3. My preference does not change a colleague’s inbox or silently stop the underlying workflow.

## DEC-7 Answer the same request from either surface

Draft · First · [Source](../meetings/2026-12-25/decisions.md#dec)

As a thread owner, I want a request in my inbox to be the same question I see in the conversation so I can answer wherever I already am.

1. When an agent asks for input, create one request identified by workspace, thread and request ID. Every owner sees the same request in their inbox. Open thread opens the precise question and its surrounding messages.
2. Answer a question in the thread. The entry resolves in every owner’s inbox and the workflow receives the answer once. Answering in the inbox writes the answer back into the same thread with attribution.
3. Two distinct unanswered questions in one thread remain distinguishable. A revision of one question updates its existing card. Replaying a delivery creates no second card.
4. An answer from an old revision cannot execute a superseded action. If access ends, an old link reveals no thread details.
5. Show whether work is waiting for my answer or continuing. An [asynchronous Codex question](../research/t3-codex.md) may still be open after its turn ends. Answering a current question reaches the active turn or starts one eligible continuation. A cancelled question never restarts work.

## DEC-8 Read a result without making a decision

Draft · First · [Source](../meetings/2026-12-25/decisions.md#dec)

As a thread owner, I want an agent to flag a result worth reading even when it needs nothing from me.

1. An agent can flag a result in its thread with one line. Each current owner receives an informational item with that line and a link to the thread. The last line of an answer counts, and replaying the same event adds no duplicate. An agent that works on a task for another one flags nothing, because its answer goes back there.
2. A notice needs no answer or acknowledgement. Show no implied approval or prepared send action. The workflow continues even if nobody opens it.
3. Proposed behavior for review — opening the thread or choosing Mark as read clears the notice for that reader only. A result that came in after the notice was shown stays. Settling the thread clears it for everyone, also when new words bring the thread back, unless its own agent settled it. If the agent later needs a decision, create a distinct shared request that any eligible owner can resolve. News of an issue are cleared in the same way, by opening the issue or with Mark as read.
