# What deserves attention?

24 December 2026 · An agent may flag anything it believes matters. The product should preserve that freedom while helping the person distinguish an alert from a request for action.

## Presentation

Keep one list. Expand one item enough to show the actual prepared work. Other rows should identify the situation and who raised it. Group by objective and underlying event, so three agents finding one problem can add evidence to one card. Preserve disagreement instead of averaging it away.

| Example                 | What the person sees                                      | What the workflow does                                  |
| ----------------------- | --------------------------------------------------------- | ------------------------------------------------------- |
| Ready reply             | Recipient, exact text, supporting context and send action | Waits only because this decision is explicitly reserved |
| Release tradeoff        | Options, recommendation, risk and timing                  | Continues independent steps while waiting               |
| Meaningful result       | What changed and why it matters                           | Continues even if nobody opens the card                 |
| Tool needs reconnection | Affected work and available recovery                      | Pauses only the dependent operation                     |
| Meeting commitment      | Accountable person and original words                     | Creates the task, then waits for voluntary delegation   |

## Learning from feedback

Microsoft’s [HAX timing guideline](https://www.microsoft.com/en-us/haxtoolkit/guideline/time-services-based-on-context/) distinguishes relevance from when to interrupt. Its [explicit feedback pattern](https://www.microsoft.com/en-us/haxtoolkit/pattern/g15-b-request-explicit-feedback-on-selected-system-outputs/) recommends asking selectively. A [randomized smartphone notification study](https://www.sciencedirect.com/science/article/pii/S0747563219302596) found benefits for some scheduled batching, with different outcomes for complete silence. It studied phones, so it cannot establish the right cadence for a work inbox.

Recommend immediate visibility in the feed, with external interruptions separately configurable. Start with one personal preference per explicit instruction. “Less like this” can group minor changes for that person. “Later” changes timing. “Wrong person” changes routing. “This is factually wrong” should initiate a source correction. None of those by itself authorizes suppressing all similar work or changing a company procedure.

Use three pieces of evidence when ordering cards: when an opportunity expires, consequences of waiting, and dependency on this person. Let the agent explain its reasoning with one sentence. A new material fact should restore a deferred item when it meets the chosen condition. Do not equate time spent reading or a dismissal with low importance.

## Keyboard interaction

[WAI-ARIA keyboard guidance](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/) uses Tab to move between controls and [button guidance](https://www.w3.org/WAI/ARIA/apg/patterns/button/) uses Enter or Space to activate. The [no keyboard trap criterion](https://www.w3.org/WAI/WCAG22/Understanding/no-keyboard-trap.html) requires a way out. Preserve normal navigation on the web. Offer an explicit rapid-review mode if testing supports Tab to send, with visible mode status, Escape to leave and no execution while editing, composing text or holding a key. The FigCraft prototype demonstrates the shortcut. It does not resolve browser accessibility.

## Test the failure cases

Have people label important events before seeing any ordering. Seed a routine completion, an unexpected win, a conflict, an expiring decision and two duplicates. Compare chronological presentation with grouping and contextual ordering using matched cases. Capture first meaningful action, missed important items by deadline, duplicates, unwanted interruptions, incorrect executions and how often the user needed to open another application. Sample hidden or grouped items to catch false negatives. Faster clearance alone is a poor success criterion.

One important test is a receipt that arrives after the person opens a draft. The card should switch to its completed result. Pressing the shortcut against the stale version must not send it again.
