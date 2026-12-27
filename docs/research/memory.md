# What an excellent company brain has to remember

Planning proposal, 24 December 2026. The test is whether a new agent can act on the right evidence, including why the team changed its mind.

## Where memory starts

An account connection grants a capability. **It copies zero content into company memory.** A workspace task, conversation, decision, published process or deliberately attached source can contribute evidence. A login, private lookup, personal agent session or provider token cannot. A person’s private meeting title should never turn up in a team autocomplete result, activity stream, trace or vector store.

Proposed boundary for review: accept company events at their point of creation. An external item enters only through an intentional workspace action, such as attaching a transcript to a project. An automation may work on a specifically designated workspace object. Do not have a background job scan personal accounts to infer which records are company business. If a provider cannot scope a request narrowly enough, fall back to an explicit share or upload.

## Five questions the product should answer

1. **What exactly was said?** Preserve the passage, speaker, timestamp or line, workspace object, revision and original link where allowed. A summary is derived evidence.
2. **What is true now?** Track claims, when they applied, when the company learned them and which claims supersede them. A late attachment can explain history without changing today’s answer.
3. **Why did it change?** Link decisions to alternatives, reasons and prior evidence. Keep two unresolved accounts visible. A model should not invent agreement.
4. **How do we do this here?** Distinguish instructions, known exceptions, good examples, experiments and outdated processes. A one-time concession is a poor default rule.
5. **Who is doing what?** Link people, agents, commitments, status, delegation and verified effects. Preserve both the accountable person and acting agent.

## Retrieval proposal to challenge

[Search](../architecture/README.md#search) now has words and meaning. This is the proposal from before it was built. Start with PostgreSQL for source records, relations and [full-text search](https://www.postgresql.org/docs/current/textsearch.html). Test embeddings with [pgvector](https://github.com/pgvector/pgvector#hybrid-search) for paraphrases. Combine exact identifiers, lexical matches and semantic candidates. Compare reciprocal rank fusion with a reranker on the same corpus. Include relevant project, date, speaker and document context with passages, following the hypothesis in [Anthropic’s contextual retrieval research](https://www.anthropic.com/news/contextual-retrieval). Evaluate on our own data before taking on the indexing cost.

Filter by workspace and allowed sources before ranking. Expand a promising result through explicit links to the decision it changed, the promise it created and the tool outcome. Deduplicate quotations. Prefer effective claims for present-tense questions and preserve historical answers for dated questions. Return the best evidence first with a source budget, confidence caveats and a path to more detail. A broad search should never consume a whole mailbox.

[Graphiti](https://github.com/getzep/graphiti) is worth comparing if time-dependent relationships remain the main failure mode. Its temporal graph model is useful to study. An extra database should earn its operational cost with measurable improvements over explicit relational links.

## Evaluation before choosing infrastructure

Adapt the separation of recall, temporal reasoning, updates and abstention in [LongMemEval](https://proceedings.iclr.cc/paper_files/paper/2025/file/d813d324dbf0598bbdc9c8e79740ed01-Paper-Conference.pdf). Add company-specific cases for process exceptions, exact identifiers, conflicting statements, current ownership, unavailable sources and cross-workspace leakage.

Use synthetic workspaces first. Freeze correct answers and citations separately from the retrieval system. Compare lexical-only, semantic-only, hybrid and hybrid with linked evidence at equal context sizes. Track whether the right passage appears in the first five results, supported claims, stale answers, inappropriate answers when evidence is missing, latency and cost. Perform a second evaluation with a task agent. Measure whether it chose the correct next action and destination. [Proposed gates](../requirements/quality.md) are starting points for review.

**Useful failure case.** A private calendar event contains a unique test phrase. A teammate asks for availability. Only the free or busy result can be used. Search, exports, suggestions, logs, summaries, model prompts for team work and vector indexes should contain zero occurrences of the phrase. Repeat after reindexing and after a backup restore.

## How much context to start with

Try a 2,000-token brief for a job, with a separate retrieval budget for follow-up questions. Include current objective, audience, last decision, owner, unresolved promises, changed facts and direct source references. Reserve space for missing or disputed evidence. [Anthropic’s context engineering guidance](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) describes just-in-time retrieval. [Lost in the Middle](https://direct.mit.edu/tacl/article/doi/10.1162/tacl_a_00638/119630/Lost-in-the-Middle-How-Language-Models-Use-Long) found position-sensitive retrieval on its evaluated models. Neither establishes the right budget for this product.

Test briefs of 1,000, 2,000 and 4,000 tokens against query-only retrieval on identical tasks. Randomize source order. Compare correct outcomes, unsupported claims, follow-up reads, time to evidence and total token cost per successful task. A helpful brief can be shorter when claims link to their underlying passages. Keep the evidence IDs consistent across chat, agent API and MCP at the same revision and access level.

The conversational search box runs a research agent. It can refine a query, open related artifacts and explain disagreements. Keep follow-ups in the same workspace thread and show which evidence was inspected. Opening a prepared action or delegating is a separate intent. Test whether a person can ask who owns a task without accidentally starting it.
