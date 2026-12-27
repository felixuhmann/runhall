# Connections

Owners and admins add MCP servers. Everyone can connect their own accounts. Agent editors choose tools.

## Sub-features

- `servers` adds a public MCP address with optional headers and removes a server with its accounts.
- `sign-in` finds out whether a server needs sign-in, a key or neither. Refresh the list of tools, revoke access or reconnect.
- `agent-tools` chooses tools in a version and shows the account a private or public agent uses.
- `plugins` previews skills and servers in one picker. A server starts without an account.
- `server-skills` lists read-only skills from each connected account.

## How to get to it (user POV)

Choose **Connections → MCP servers**. In an agent’s chat choose **Settings → Tools**.

## Driving it with verify-app

1. As Mira, open `$TEAM/connections/mcp-servers` and choose **Add server**. Name it Mail. Replace the final `/v1` of the scripted model address with `/mail` and enter that address.
2. Connect **Workspace default**, enter an account name and choose **Continue**. Check the host, then **Continue to sign in**. Reload to check the account and two tools.
3. As a member, check that only **Your account** appears. Add another server as Mira with the path `/mail/key`. Connect as the member, choose **Continue**, then enter an invented **Key**. A second member must see neither that name nor its tools.
4. Open a public agent’s **Tools**. Check the inherited name, choose **send**, save and reload. Connect an agent account and check you return to **Tools**. Revoke it and check **Reconnect** names the account and the tool. Reconnect, then choose **Use workspace default** and check the name before confirming.
5. For a server with headers, use `/mail/header`, choose **Add header** and enter `X-API-Key` with the scripted value `invisible-header`. After **Continue**, it connects without another prompt. The value stays hidden. Use `/mail/guest` to check a server that needs nothing.
6. Set the scripted default model to `teammate`. Select **read** and **send**. Check **On** and **Ask** respectively. As another member, send `Use mail send`. Check that the account is separate from the arguments. The required subject comes first as text, followed by the copies array and draft flag as JSON. Choose **Allow once** and reload. The card still says **Delivered**. In a new thread, send `Use mail read` and expand the work and the tool reply. No card appears.
7. Choose **Add plugin**. In the [skills picker](skills.md), use a folder or the GitHub stand-in with a root `plugin.json`, `skills/letters/SKILL.md` and `mcp.json`. Use the 1.1.0 schemas and a `streamable-http` server Mail at the scripted model host with path `/mail/skills`. Check the address before selecting the server. **Install selected** adds both. Connect an account and open **Skills**. Search for **postage** and check **Read only** beside it and the account under it. A reload keeps both.
8. Choose **Add plugin** and **Show plugin** again. Unchanged skills and servers say **Same** and have no switch. Change the instructions in the repository. Open **See what changes** and choose **Apply update**. A changed server shows its old and new addresses and warns that everyone must sign in again. An archived skill offers to restore it. Check the installed repository on a second offer. Rename a server in the manifest and check the preview points to **MCP servers** for removing the old one. Upload two release zips with different wrapping folders. A local edit stays when the second zip offers the same skill.
9. Put `requires: [Mail]` in the frontmatter of letters. Open the skill and choose **Connect** beside **Needs Mail**. For OAuth use the path `/mail` and check sign-in returns to the same skill. After connecting your account, check the hint disappears, also after reloading. A public agent still needs its own or the workspace account. Check **Choose its tools** after signing in. Select **read** and save. The hint goes away. Switch the rule to **Off** and it returns. Start `/letters` and check its prompt. Someone without edit access sees whom to ask.
10. Save proof with `app proof mira connections/tools`. Repeat at phone width and in dark mode.

## Gotchas

- The scripted server works only on this throwaway installation or in tests. Real servers need public HTTPS.
- A public agent keeps its account in **Only me**. A private agent uses your account, including when someone shared the agent.
- Reconnecting while a card waits leaves it tied to the previous account. Approving it sends nothing.
