# Meetings and internal commitments

```mermaid
flowchart LR
  N[New meeting] -->|Input available| K[Record with live transcript]
  I[Issue] --> J[Check inputs and audience]
  J --> K
  K -->|Pause| L[Capture paused]
  L -->|Resume| K
  K -->|Stop and save| M[Save final transcript]
  L -->|Stop and save| M
  V[Audio upload] --> T[Transcribe]
  T --> M
  M --> X[Delete temporary audio]
  M -->|Keep or match issue link| B
  A[Existing transcript] --> B[Identify meeting and speakers]
  B --> C[Meeting transcription agent]
  C --> D[Capture internal commitments]
  C --> E[Unresolved choice]
  D --> F{Owner delegates?}
  F -->|Yes| G[Agent acts]
  F -->|No| H[Owner keeps task]
```

## MEET-1 Import existing meeting text

Draft · First · [Source](../meetings/2026-12-24/decisions.md#meet)

As a teammate, I want to add an existing transcript so the team can use a meeting without a recording bot.

1. Pasting speaker-labeled text or uploading a supported transcript creates one meeting and a searchable source.
2. Preserve available timestamps, speakers and participants, including people with no task.
3. An unsupported upload leaves no partial tasks and explains how to retry.

## MEET-2 Extract commitments by speaker

Draft · First · [Source](../meetings/2026-12-24/decisions.md#meet)

As a participant, I want to leave a discussion with my work already captured.

1. Given Ana says “I’ll send the deck” and Jay says “I’ll check the numbers”, capture two internal actions with distinct owners and exact source links.
2. “We might redo pricing” creates no assigned commitment and “I won’t send it” creates no task.
3. “By Friday” uses the meeting date and timezone, and a missing date stays unset.

## MEET-3 Keep outcomes internal

Draft · First · [Source](../meetings/2026-12-24/decisions.md#meet)

As a participant, I want my personal action list and the team’s decisions together so I know what changed.

1. A meeting with two teammates and a guest produces separate internal views containing each member’s actions and the common decisions.
2. A member with no tasks sees an empty action list.
3. A guest promise remains attributable in context but creates no guest assignment, outgoing message or invitation.

## MEET-4 Choose whether to delegate

Draft · First · [Source](../meetings/2026-12-24/decisions.md#meet)

As a task owner, I want to decide when to send my agent so a promise stays mine until I hand it off.

1. Creating a meeting action starts zero execution runs and causes no external writes on its behalf.
2. Choosing an agent and delegating once starts one run with the evidence, desired outcome, deadline and accountable human.
3. Duplicate submissions return the existing run, and its status appears on the original task.

## MEET-5 Transcribe supplied audio

Draft · Later · [Source](../meetings/2026-12-24/decisions.md#meet)

As a teammate, I want to provide local audio when I lack a transcript so I can use the same workflow.

1. A supplied recording goes to the configured transcription service with visible processing status.
2. Unknown speakers stay unmapped until identified and failed transcription creates no assigned work.
3. The result uses the same import and deduplication path as text and reports when the temporary audio is removed.

## MEET-6 Prepare for the next discussion

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#meet)

As a returning attendee, I want a short brief so we can start with changes.

1. For a recurring meeting, list prior decisions, unfinished promises and changed facts with citations.
2. Completed promises appear under results and stay out of open work.
3. A canceled event produces no briefing notification.

## MEET-7 Reconcile overlapping notes

Draft · First · [Source](../meetings/2026-12-24/decisions.md#meet)

As a team lead, I want one reliable meeting record when several people bring notes.

1. Matching provider IDs or a verified common calendar occurrence connect the sources to one meeting.
2. Two imports of the same commitment yield one task with both sources, and unrelated same-title meetings stay distinct.
3. A corrected transcript marks changes without overwriting an owner’s completed work.

## MEET-8 Record a meeting from an issue

Draft · First · [Source](../meetings/2026-12-25/decisions.md#meet)

As a teammate, I want to start recording from the issue we are discussing so I can follow the conversation live without leaving the workspace.

1. Record meeting on an issue preselects that issue and opens audio input setup. Show the audience before capture. Denied access leaves no recording.
2. During recording, show elapsed time, input activity, any linked issue and timestamped speaker turns as speech arrives. Distinguish provisional text from confirmed words and leave unknown speakers unidentified.
3. Pause stops capture and transcription. Resume continues the same meeting. Stop and save works in either state and excludes later speech. A disconnection shows the gap and offers recovery without silently recording.

## MEET-9 Return to a recorded discussion

Draft · First · [Source](../meetings/2026-12-24/decisions.md#meet)

As a participant, I want the transcript available on the original issue so people and agents can check exactly what was agreed.

1. Saving creates one record in the company brain. Opening the transcript from issue activity and returning preserves the issue ID and status.
2. Live suggestions stay provisional. The meeting agent processes the saved transcript and records confirmed internal commitments once, with speaker and timestamp. Stopping before a promise creates no action for it. Executing an action requires separate delegation.
3. A question about the meeting cites the saved speaker turn and links to the transcript. A viewer who cannot read the meeting cannot retrieve its contents through the issue or an agent.

## MEET-10 Browse meetings in a table

Draft · First · [Source](../meetings/2026-12-25/decisions.md#meet)

As a teammate, I want to scan meeting records so I can find a transcript, check its status or follow up on a commitment.

1. Each row shows the meeting, date, participants, duration, transcript status and actions. Open a row to reach the transcript, brief or required follow-up.
2. Keep New meeting visible in Notetaker. Put uploads, duplicate review and external tools in the three-dot menu.
3. A processing or duplicate entry exposes the next step without creating another set of commitments.

## MEET-11 Start recording without an issue

Draft · First · [Source](../meetings/2026-12-25/decisions.md#meet)

As a teammate, I want New meeting to start capture immediately so organizing the discussion can wait.

1. With microphone permission already granted, New meeting opens the live transcript and starts microphone capture without asking for an issue, project or attendee list. Show the recording state, active inputs and audience. Computer audio requires a separate choice.
2. When access is missing, request the necessary permission. A refusal leaves no recording or commitments. Pause and resume use the same meeting ID.
3. After saving, keep any issue chosen at the start. Otherwise match a clear reference to a permitted issue. An ambiguous reference leaves the transcript available for manual linking.
4. An authorized participant can correct the association without recreating the meeting or its commitments. No bot joins a call.

## MEET-12 Capture both sides of a remote meeting

Draft · First · [Source](../meetings/2026-12-25/decisions.md#meet)

As a participant wearing headphones, I want my voice and the other speakers in the same live transcript even when the meeting runs in another app.

1. From Notetaker or an issue, I can add computer audio to my microphone. Explain that whole-computer audio can include unrelated apps and notifications. Require an explicit selection each time. Never store or transmit screen images.
2. Use the web app when the browser and OS offer the requested sound. Distinguish microphone, shared tab and whole computer. If the source scope is uncertain, say so. Show activity for each input separately.
3. If sharing is canceled, unavailable or produces no usable audio, tell me which inputs are active. Offer another selection, microphone alone or the macOS app where available. Never claim the other side is being captured from microphone activity alone.
4. Adding or losing an input keeps the same meeting, workspace, audience and issue link. Mark gaps, pause both inputs together and release every capture track on stop. No calendar connection or meeting bot is required.

## MEET-13 Remove temporary meeting audio

Draft · First · [Source](../meetings/2026-12-25/decisions.md#meet)

As a participant, I want the transcript kept without leaving a permanent recording of our voices.

1. For live capture and uploaded audio, delete temporary audio as soon as the final transcript is saved. Speaker review, issue matching and agent processing never postpone deletion. Leave the uploader’s original file alone.
2. Keep audio only for retryable transcription failures, for at most 24 hours. Show the deadline. Delete on earlier success, cancellation, terminal failure or expiry. Retrying never extends the original deadline.
3. After expiry, explain when a new upload is needed. A stale worker cannot restore or reuse audio. The transcript and its citations follow the meeting’s permissions and retention rules independently.
4. Apply the same limit to provider copies. Distinguish deletion requested from deletion confirmed. See the [deletion checks](../NON_FUNCTIONAL.md#nfr-17-temporary-audio-deletion).

## MEET-14 Process a transcript with the meeting agent

Draft · First · [Source](../meetings/2026-12-25/decisions.md#meet)

As a participant, I want the meeting transcription agent to use the saved discussion so I can trace outcomes to what people said.

1. A finalized recording, uploaded transcript or explicitly supplied tool transcript enters the same agent workflow. Use the permitted transcript revision, meeting context and available speaker and timestamp references. A partial speech result cannot create durable assignments.
2. Keep the saved transcript usable if analysis fails. Retry from text without retaining audio, transcribing again or duplicating existing actions. Recheck access on retry.
3. Keep outcomes internal. People choose whether to delegate their commitments. Processing a meeting never executes the promises it finds.

The agent’s instructions, output format and choice between an issue and a separate action remain deferred. MEET-2 through MEET-4 describe desired outcomes and draft examples.
