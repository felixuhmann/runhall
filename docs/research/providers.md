# Who pays for inference?

First-party policy review on 24 December 2026, updated for Claude Code on 25 December. This is a product interpretation for planning. Recheck the relevant terms and onboarding eligibility before shipping any sign-in option.

## Can the same agent run on a laptop and in the cloud?

Yes. Keep a single workspace and agent definition. The [December 25 prototype decision](../meetings/2026-12-25/decisions.md#model) ties payment to the environment. The personal companion can use an eligible subscription in Only me mode. Server and cloud runs use the workspace API. Some providers also support API keys on personal computers, which the prototype omits. A company can run its own always-on worker. In both cases the provider decides which requests qualify for a plan. Running a client locally still sends prompts to the selected model provider unless inference is local too.

### How the other products handle it

| Product                   | Documented behavior                                                                                                                                                                                                                                                                                                                                                                                              | Implication for Runhall                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| [Conductor](conductor.md) | Cloud supports multiplayer chats and personal subscriptions. OpenAI lists Conductor for plan usage. A shared API key takes precedence over a personal API key for the same agent.                                                                                                                                                                                                                                | Confirm who pays when a second author steers a turn. Keep the authenticated caller, billing account and tool identity separate. |
| T3 Code                   | [Remote access](https://t3.codes/docs/remote-access) controls a host that stays online. [Claude](https://t3.codes/docs/providers-claude) runs the installed CLI with its sign-in. [Codex](https://t3.codes/docs/providers-codex) supports CLI sign-in, API keys and a ChatGPT account connection.                                                                                                                | Let a browser control a paired host. Keep provider authentication with the host running the work.                               |
| Orca                      | [Bots](https://orca.dev/docs/bots) run on a machine with signed-in agents. [Remote servers](https://orca.dev/docs/remote-servers) have their own sessions and credentials. [Who can ask](https://orca.dev/docs/bots/security) defaults to the owner and can include teammates.                                                                                                                                   | Separate the machine from the UI. A bot access list does not establish whose subscription can pay for a teammate’s request.     |
| Hermes Agent              | Its [provider guide](https://hermes-agent.nousresearch.com/docs/integrations/providers) lists Nous Portal, ChatGPT/Codex and API keys. The direct Claude Max OAuth path is described as drawing on extra credits. A separate [experimental plugin](https://hermes-agent.nousresearch.com/docs/plugins/claude-subscription-directsdk) uses the signed-in, unmodified Claude Code executable.                      | Show the precise provider and billing method. An OAuth sign-in alone tells us very little about what gets charged.              |
| Pi and Pi Durable         | [Pi subscriptions](https://docs.earendil.com/pi/latest/subscriptions) support provider-specific sign-ins and plan keys. The experimental [durable harness](https://docs.earendil.com/pi/latest/durable) persists turns and tool calls. The [multiplayer demo](https://github.com/earendil-works/pi-durable-cloudflare) uses an OpenAI API key on the server and explicitly omits authentication and rate limits. | Reuse the shared-session design. We still need to enforce tenant access and decide which account pays for every run.            |

These are documented product behaviors. We did not test these clients or inspect any vendor’s private agreements. Provider terms govern our own integration.

### Proposed defaults

| Work                                                                          | Execution and payment                                                                                 | If unavailable                                                                        |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| I ask my own agent a question                                                 | A paired laptop with an eligible personal plan, or my workspace endpoint by choice                    | Keep it pending. Offer a separately priced API run when allowed.                      |
| My personal morning brief                                                     | An explicitly enabled personal schedule on my device if supported, otherwise my private workspace API | Show when the device was last online. Never borrow another user’s account.            |
| A teammate steers a company agent, a webhook arrives or a team workflow fires | Always-on workspace worker with that workspace’s API key or approved organizational billing           | Retry within the workspace budget or report the gap.                                  |
| A company laptop has the files a shared job needs                             | A workspace-authorized tool on that device, with model calls billed to the workspace                  | Wait for that tool or use a previously authorized equivalent.                         |
| Live meeting transcription                                                    | A configured transcription service or local speech model, billed separately from summarization        | Mark the missing interval. Never assume a chat plan includes streaming transcription. |

**Example.** Mira starts a personal analysis of BIL-42 using a permitted excerpt. She publishes a summary to the ticket. Jay can read that result. If he asks the company agent to verify the fix, start a new workspace-funded run with a reference to the published result. Keep Mira’s private transcript, tokens and provider session on her device. Jay sees only what Mira deliberately shared. A team agent stays autonomous on its own budget.

## Thread ownership and personal subscriptions

The [terms and source review](thread-sharing.md) separates viewing output, resuming work on another machine and allowing a colleague to act. Personal plans are private-only. After a confirmed stop, an owner can publish permitted history as a separate shared copy. Subsequent requests use workspace inference and company tool accounts. A transfer of shared ownership never provides a personal login.

OpenAI supports read-only snapshots and native host handoff. T3 Code imports history on a linked machine. Neither mechanism gives another person permission to use a subscriber’s runtime. Claude Code’s own link sharing can include future messages and tool results. The integration must verify each provider’s supported path.

## Company jobs

Start with a workspace-owned inference connection on both self-hosted and managed installations. Isolate secrets, quotas and usage per workspace, even when several share a server. Let the administrator choose an OpenAI-compatible base URL, key, model and capability profile. [Ollama](https://docs.ollama.com/api/openai) describes compatibility with parts of the OpenAI API. Test tool calling, streaming, structured results, embeddings and context limits separately. Keep native provider adapters possible. An OpenAI-compatible chat endpoint alone does not ensure every provider’s features work.

For a concrete cost discussion, measure retrieved context, repeated instructions, tool results, cached input, output and retries per completed job. At 20 people with 10 jobs each per workday over 20 days, that is 4,000 jobs. At 8,000 input and 1,000 output tokens per job the monthly volume is 32M input and 4M output before retries. Multiply 32 and 4 by the chosen rates per million. Cutting irrelevant input in half saves 16M tokens in this example. This is an illustration, not observed demand.

## Anthropic

[Claude Code’s credential rules](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use) distinguish ordinary individual use from developers building a product. Third parties must not collect or intermediate Claude.ai credentials or route customer requests through personal plan credentials. The new [Sign in with Claude beta](https://support.claude.com/en/articles/19079089-use-your-claude-account-to-sign-in-to-other-apps) can establish identity. Anthropic explicitly says the app cannot use the person’s plan through that login.

The same page discusses offering **unmodified Claude Code** under commercial terms, preserving native sign-in methods, with each end user authenticating and paying directly. Use the [T3 Code integration pattern](t3-claude.md) for eligible personal work in Runhall chat. Keep it separate from the server-side model adapter. [The Agent SDK support article](https://support.claude.com/en/articles/15036540) describes how an individual’s usage is metered. It is not a grant to embed consumer OAuth in a shared service.

### Using Claude Code directly

The primary design runs Claude Code on the paired Mac and renders its conversation in Runhall. A separate option is to open the official application. Anthropic [documents a link for opening Claude Code in Claude Desktop](https://support.claude.com/en/articles/14729294-open-claude-desktop-with-a-link) and a [separate terminal link](https://code.claude.com/docs/en/deep-links). Both prefill a prompt for the user to send. The [Code tab](https://code.claude.com/docs/en/desktop-quickstart) supports eligible subscriptions. Neither link requires Runhall to handle an Anthropic token.

Proposed macOS flow for [LINK-8](../requirements/integrations.md#link-8-connect-a-local-harness-to-the-workspace-gateway) with an installed client and a reachable Runhall server.

1. Enable the workspace’s [HTTP MCP connection](https://code.claude.com/docs/en/mcp) in Claude Code. The user authorizes Runhall access for one workspace. Claude authenticates and bills its own user independently. Check the effective account in Claude Code with [`/status`](https://code.claude.com/docs/en/authentication). An approved API key can take precedence over a plan.
2. Select **Open in Claude Code** on an issue. Use `claude://code/new?q=…` with a short instruction and an opaque workspace-bound reference. Keep private text, credentials and authorization grants out of URLs. Supply a folder only when needed. Claude Desktop asks the user to confirm it.
3. The user sends the prompt in Claude. Claude retrieves the issue and permitted context through the gateway. The reference grants no access by itself. Verify the workspace even when the user has several organizations connected. The local session stays private. Runhall sees the calls it serves, with no automatic transcript import or control of that session.
4. The user can contribute a selected result under the [sharing rules](thread-sharing.md). Starting a shared agent through MCP creates a separate workspace-funded run. Only the owner can initiate personal plan work. A teammate’s input cannot wake the personal session.

**Subscription eligibility inside Runhall chat** still needs confirmation. The [Agent SDK guidance](https://platform.claude.com/docs/en/agent-sdk/overview) requires prior approval for offering Claude.ai login or plan limits in third-party products. Anthropic’s [conditions for offering Claude Code](https://code.claude.com/docs/en/legal-and-compliance) require commercial terms when running it in a product, the unmodified binary, all built-in authentication methods and direct user authentication and billing. The [programmatic CLI](https://code.claude.com/docs/en/headless) can stream results. Individual plan metering for `claude -p` does not establish permission to use a consumer plan as a third-party backend. Verify the precise launch, input and output flow with Anthropic before promising embedded subscription execution. Use workspace API billing for company jobs.

Test Desktop and CLI configuration separately on a clean Mac. Check subscription versus API billing, inaccessible workspaces, missing MCP configuration and revocation. A successful launch alone proves neither tool access nor the payer. This was a documentation review only.

### Company billing

**Promising early cost option.** [Anthropic’s monthly API credit program](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans) lists Max at $100, Ultra at $200 and eligible Team seats at $20 Standard or $100 Premium per month, with a $500 Team cap. Free, Pro and Enterprise are excluded in that article. There is a seven-day eligibility requirement and one linked Console organization per plan, with one plan per receiving organization. Ten eligible Standard seats would yield $200 in monthly API credits under those terms. The administrator claims credits with Anthropic and configures the organization’s API key. Verify eligibility and credit terms for the actual deployment. Do not promise unlimited usage or stack individual plans.

For hosted customers, [Claude Platform linked billing](https://platform.claude.com/docs/en/manage-claude/oauth-apps/linked-billing) is a separate beta. A customer administrator can approve billing to their organization. The monthly plan credits above explicitly exclude requests through linked billing. [Credit terms](https://www.anthropic.com/legal/credit-terms) prohibit transfer or resale. For the pilot, verify actual credit consumption on a direct API request by the eligible organization. Never aggregate credits across customers.

## OpenAI

[T3’s Codex implementation](t3-codex.md) uses the same app-server protocol for CLI sign-in and a separate ChatGPT connection. [OpenAI’s authentication guidance](https://developers.openai.com/codex/app-server/#auth-endpoints) excludes built-in app-server authentication for commercial or hosted services. Prioritize Sign in with ChatGPT for the eligible local companion and confirm the hosted path separately.

[Sign in with ChatGPT for open-source clients](https://developers.openai.com/siwc/token-sharing-open-source/) documents eligible Responses API access and user-bound registration. [Codex app-server integration](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server) has a documented path. This makes an optional personal companion worth evaluating.

Under the [scope-specific terms](https://openai.com/policies/sign-in-with-chatgpt-terms/), plan requests must run locally or on a runtime controlled solely by that user. Persisted tokens must stay local under user control. Background activity requires express authorization. Another teammate’s actions must never trigger usage against that plan. No pooling, account rotation to bypass limits, unrelated API proxying or payment requirement for access to that plan feature. The open-source guide points paid or remotely hosted products to a separate interest process.

A dedicated company server shared by 12 employees does not meet the sole-user condition merely because it is self-hosted. A personal companion could run a user’s own explicit job and contribute the result to the team. If it is offline or the user disconnects, report that state. Switching to company billing should be an explicit choice.

OpenAI also documents a [self-hosted VM](https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms) for the same user. Its credential transfer instructions need reconciliation with the terms’ local persistence requirement. Start on the user’s own device. Confirm remote custody and [paid or hosted eligibility](https://openai.com/form/sign-in-with-chatgpt-interest/) before offering those configurations.

The [preview limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) exclude the transcription API and hosted MCP tools. Codex app-server can still execute supported local MCP tools. Keep durable history in the appropriate workspace or personal client and distinguish client scheduling from the unsupported Responses background parameter. On [usage limits](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery), pause and direct the user to usage settings.

## Proposed decision

Design the [execution environments](../architecture/README.md#execution-environments) together. Prove the workspace worker on direct API billing and a free personal companion on eligible ChatGPT plan usage. Use the [T3-style local Claude adapter](t3-claude.md) for private Claude sessions where eligible. Confirm the distribution model with each provider before advertising support. No provider credentials have been connected or tested.

## Cost sensitivity for the example company

Illustrative standard text pricing checked on 24 December 2026. Hold tokens constant to isolate pricing. Actual tokenization, quality and retries vary by model.

| Model                                                                         | Input per million | Output per million | 32M input + 4M output | Per 4,000-job month with twice the input |
| ----------------------------------------------------------------------------- | ----------------: | -----------------: | --------------------: | ---------------------------------------: |
| [GPT-5.4 mini](https://developers.openai.com/api/docs/pricing/)               |             $0.75 |              $4.50 |                   $42 |                                      $66 |
| [Claude Haiku 4.5](https://platform.claude.com/docs/en/about-claude/pricing)  |                $1 |                 $5 |                   $52 |                                      $84 |
| [Claude Sonnet 4.6](https://platform.claude.com/docs/en/about-claude/pricing) |                $3 |                $15 |                  $156 |                                     $252 |

This excludes tools, audio, embeddings, hosting, discounts and taxes. A workflow with ten model turns can repeatedly send overlapping context. Meter the whole job and compare cost per verified outcome. Do not select a model solely on token price. Recheck rates and eligibility before quoting a customer.
