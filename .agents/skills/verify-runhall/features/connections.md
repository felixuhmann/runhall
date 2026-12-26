# Connections

Owners and admins add tool servers. Everyone can connect their own accounts. Agent editors choose tools.

## Sub-features

- `servers` adds a public MCP address and removes a server with its accounts.
- `sign-in` connects with OAuth, an API key or no sign-in. Refresh the list of tools, revoke access or reconnect.
- `agent-tools` chooses tools in a version and shows the account a private or public agent uses.

## How to get to it (user POV)

Choose **Connections → Tool servers**. In an agent’s chat choose **Settings → Tools**.

## Driving it with verify-app

1. As Mira, open `$TEAM/connections/servers` and choose **Add server**. Name it Mail. Replace the final `/v1` of the scripted model address with `/mail` and enter that address.
2. Connect **Workspace default**, enter a label, choose **Sign in**, check the host, then **Continue to sign in**. Reload to check the account and two tools.
3. As a member, check that only **Your account** appears. Connect with **API key** and an invented key. A second member must see neither that label nor its tools.
4. Open a public agent’s **Tools**. Check the inherited label, choose **send**, save and reload. Connect an agent account. Revoke it and check **Reconnect needed**. Reconnect, then choose **Use workspace default** and check the label before confirming.
5. Save proof with `app proof mira connections/tools`. Repeat at phone width and in dark mode.

## Gotchas

- The scripted server works only on this throwaway installation or in tests. Real servers need public HTTPS.
- A public agent keeps its account in **Only me**. A private agent uses your account, including when someone shared the agent.
- Connecting and selecting tools do not start a run. Model calls and approval cards are still to come.
