# Learning skills without rewriting company policy

24 December 2026 · Let an agent improve how it does a job. Keep a separate record of who established the business rule the job is meant to follow.

## Four kinds of knowledge

| Kind                | Example                                       | How it changes                                                                   |
| ------------------- | --------------------------------------------- | -------------------------------------------------------------------------------- |
| Observation         | Three pilots got a 30-minute kickoff          | Evidence changes or a counterexample arrives                                     |
| Personal preference | Mira asks for shorter emails                  | Mira gives feedback or withdraws it                                              |
| Skill               | Put the proposed time in the first sentence   | Replay and compare candidate behavior                                            |
| Company procedure   | Only the account owner can grant an exception | A workspace decision or authorized policy owner establishes a new effective rule |

An agent can propose policy and can enact it if the company explicitly delegates that authority. Repetition alone never establishes the mandate. Keep the scope, cited decision, owner, effective date and superseded version. An exception for Northstar should still be retrievable when handling Northstar.

## Portable skills

Use the [Agent Skills format](https://agentskills.io/specification) as an interchange option. Keep the required name and description in the skill document, load instructions when relevant and include supporting references selectively. Preserve the upstream license and version. Keep environment bindings, secrets and deployment-specific grants outside the package. Treat optional executable assets as code requiring a compatible execution environment. An installed instruction set does not automatically gain credentials.

The [GEPA paper](https://arxiv.org/abs/2507.19457) provides evidence for using execution feedback to propose revised natural-language instructions. It does not establish that unconstrained updates improve business outcomes. The [Agent Skills evaluation guide](https://agentskills.io/skill-creation/evaluating-skills) recommends direct baseline comparisons. [Anthropic’s evaluation guidance](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents) distinguishes the recorded conversation from the actual outcome and recommends multiple trials.

## Proposed improvement loop

1. Collect explicit corrections and observed results only from workspace examples permitted for evaluation. Remove private and provider-restricted material. A simulated example can reproduce the failure without copying the customer’s data.
2. Tie a candidate edit to its failure cases. Keep a diff and a reason. Do not change tool permissions, declared purpose, company process or audience through a wording update.
3. Compare current and candidate versions on identical inputs with a fixed model, tool fixtures and multiple trials. Separate tuning examples from a held-out set split by customer or time. Evaluate a new capability against a no-skill baseline too.
4. Test observable outcomes. For a scheduling skill, check whether a permitted slot was booked once, for the right participants, at the right instant. Include a cancellation, changed timezone, no availability, guest promise and a missing source.
5. Under the workspace’s chosen policy, automatically promote a version that improves the agreed outcome without critical regressions. If quality is tied, prefer the simpler or less expensive version. Keep existing runs pinned and log a rollback point.
6. Check live results for drift. A larger reply rate with more opt-outs is a tradeoff to surface, not evidence of an unqualified win. Roll back future work without claiming past sends can be undone.

**Evidence still required.** Determine a useful sample size from actual job frequency and variation. For rare or high-consequence events, do not claim statistical improvement from a handful of examples. Keep concrete counterexamples in the regression suite.
