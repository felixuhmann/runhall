# Memory quality and operational reliability

```mermaid
flowchart LR
  A[Replay fixed corpus] --> B[Measure retrieval and action quality]
  B --> C[Inspect failures by source]
  C --> D[Adjust and compare]
```

Use the [measurement profiles and non-functional requirements](../NON_FUNCTIONAL.md) when evaluating these draft thresholds.

## QUAL-1 Measure grounded recall

Draft · First · [Source](../meetings/2026-12-24/decisions.md#qual)

As a product owner, I want a reproducible benchmark so improvements are demonstrable.

1. On 100 answerable labeled questions spanning meetings, mail, calendar and GitHub, at least 90 of 100 top-five result sets contain the expected passage.
2. At least 95 of 100 sampled factual claims are supported by the linked passage under manual review.
3. On 20 unanswerable questions, at least 19 explicitly report insufficient evidence.

## QUAL-2 Measure action quality

Draft · First · [Source](../meetings/2026-12-24/decisions.md#qual)

As a meeting owner, I want commitments assigned accurately so automation is useful.

1. On 50 labeled transcripts with at least 100 commitments, owner-and-action precision reaches 95% and recall reaches 90%.
2. Replay each transcript twice and count zero duplicated effects.
3. Report separate errors for ambiguous names, negations, revised dates and guest speakers.

## QUAL-3 Keep memory responsive

Draft · First · [Source](../meetings/2026-12-24/decisions.md#qual)

As a teammate, I want fast retrieval so I use it in live conversation.

1. On 4 vCPU, 8 GiB RAM, 100,000 passages, warm index and 20 concurrent users, p95 server search time stays below 750 ms across 1,000 queries.
2. On desktop Chromium using the [client profile](../NON_FUNCTIONAL.md#how-to-measure), p95 time to first readable source is under 2 seconds across 50 warm visits.
3. Measure generated answer latency separately from source retrieval.

## QUAL-4 Forget a source

Draft · First · [Source](../meetings/2026-12-24/decisions.md#qual)

As a workspace operator, I want revocation and erasure to propagate so retention choices mean something.

1. After a successful revoke, none of 100 cross-audience queries retrieves affected text, citations or cached answers.
2. Moving a page to Trash immediately excludes it from retrieval and agent context. After 30 days, purge the page, its embeddings and single-page derivatives. Only an authorized restore within that window can return it to search.
3. Replay or restore cannot silently recreate deleted records.

## QUAL-5 Recover after interruption

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#qual)

As an operator, I want workers to resume correctly so I can trust unattended work.

1. Kill a worker after provider acceptance and before local receipt in 25 simulated runs.
2. Every run reconciles or remains explicitly uncertain with zero duplicate external effects.
3. A healthy connector continues processing while one provider is offline.
