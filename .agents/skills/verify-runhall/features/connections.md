# Connections

Owners and admins add MCP servers for every agent, and whoever can edit an agent adds them for it. Everyone can connect their own accounts. Agent editors choose tools. A plugin brings skills and servers together.

## Sub-features

- `servers` adds a public MCP address with optional headers and removes a server with its accounts.
- `one-agent` adds a server or a plugin that only one agent can work with, from its settings or from Connections.
- `sign-in` finds out whether a server needs sign-in, a key or neither. Refresh the list of tools, revoke access or reconnect.
- `agent-tools` chooses tools in a version and shows the account a private or public agent uses.
- `plugins` lists each plugin with what it brought. Adding one previews its skills and servers. A server starts without an account.
- `update-plugin` looks at the same place again and offers what is new or changed.
- `remove-plugin` names what goes with it, then archives its skills and removes its servers.
- `server-skills` lists read-only skills from each connected account.

## How to get to it (user POV)

Choose **Connections → MCP servers** or **Plugins**. In an agent’s chat choose **Settings → Tools**.

## Driving it with verify-app

1. As Mira, open `$TEAM/connections/mcp-servers` and choose **Add MCP server**. **Who it is for** says **Every agent**. Name it Mail. Replace the final `/v1` of the scripted model address with `/mail` and enter that address.
2. Connect **Workspace default**, enter an account name and choose **Continue**. Check the host, then **Continue to sign in**. Reload to check the account and two tools.
3. As a member, check that only **Your account** appears. Add another server as Mira with the path `/mail/key`. Connect as the member, choose **Continue**, then enter an invented **Key**. A second member must see neither that name nor its tools.
4. Open a public agent’s **Tools**. Check the inherited name, choose **send**, save and reload. Connect an agent account and check you return to **Tools**. Revoke it and check **Reconnect** names the account and the tool. Reconnect, then choose **Use workspace default** and check the name before confirming.
5. For a server with headers, use `/mail/header`, choose **Add header** and enter `X-API-Key` with the scripted value `invisible-header`. After **Continue**, it connects without another prompt. The value stays hidden. Use `/mail/guest` to check a server that needs nothing.
6. Set the scripted default model to `teammate`. Select **read** and **send**. Check **On** and **Ask** respectively. As another member, send `Use mail send`. Check that the account is separate from the arguments. The required subject comes first as text, followed by the copies array and draft flag as JSON. Choose **Allow once** and reload. The card still says **Delivered**. In a new thread, send `Use mail read` and expand the work and the tool reply. No card appears.
7. Under **Plugins**, choose **Add plugin**. It is not offered anywhere else. Use a folder or the GitHub stand-in with a root `plugin.json`, `skills/letters/SKILL.md` and `mcp.json`. Use the 1.1.0 schemas and a `streamable-http` server Mail at the scripted model host with path `/mail/skills`. Add a server of the type `stdio`, one with `headers` and a `hooks.json` with `{"hooks":{"Stop":[]}}`. **Left out** names each of the three with its reason. Check the address before selecting the server. **Install selected** adds both, and the plugin stands under **Plugins** with a link to each. **Skills** and **MCP servers** name the plugin too. Connect an account and open **Skills**. Search for **postage** and check **Read only** beside it and the account under it. A reload keeps both. A repository without `plugin.json` says so and leads to **Add skill**. A link to the whole plugin under **Add skill** offers nothing to install and leads to **Add plugin** with the link kept.
8. On the plugin, choose **Look for updates**. Unchanged skills and servers say **Same** and have no switch. Change the instructions in the repository. Open **See what changes** and choose **Apply update**. A changed server shows its old and new addresses and warns that everyone must sign in again. An archived skill offers to restore it. Take a skill or server out of the repository and check **No longer in this plugin** names it with a link. Change only the name in `plugin.json` and look for updates. The preview names the old plugin, and nothing is switched on. Upload two release zips with different wrapping folders. A local edit stays when the second zip offers the same skill. As a member, install a plugin as **Mine**. Nobody else sees it under **Plugins**, and **Look for updates** starts on **Mine**, also after its only skill was replaced by another in the repository. The new one is off, and **No longer in this plugin** names the old one. For a plugin with a server, a member reads that only an admin can remove it. As Mira, switch `letters` on for an agent and choose the bin on the plugin. The question names the skills, the servers and the agent. Add another part of it in a second tab and choose **Remove plugin**. Nothing goes, and the question names the new part too. **Remove plugin** archives the skills and removes the servers, also for the member after a reload.
9. Put `requires: [Mail]` in the frontmatter of letters. Open the skill and choose **Connect** beside **Needs Mail**. For OAuth use the path `/mail` and check sign-in returns to the same skill. After connecting your account, check the hint disappears, also after reloading. A public agent still needs its own or the workspace account. Check **Choose its tools** after signing in. Select **read** and save. The hint goes away. Switch the rule to **Off** and it returns. Start `/letters` and check its prompt. Someone without edit access sees whom to ask.
10. As a member, make the private agents Payroll and Cleo. In the settings of Payroll choose **Tools**, then **Add MCP server**. Payroll is already chosen. Add Payslips with the path `/mail`, connect your account, select **read** and save. `Use mail read` works in Payroll. The settings of Cleo do not show the server, and `Use mail read` finds no tool there. **Connections → MCP servers** says **Only for Payroll**. A second member does not see it. For a public agent the card says **Account of** with its name, and there is no workspace default. Try the bin on the card. Then delete Payroll and check that its server is gone.
11. In the settings of Payroll choose **Tools**, then **Add plugin**, and upload a zip with one skill and the server Mail at `/mail`. **One agent** and Payroll are chosen, also after switching to **Upload** and after a reload. A member has the switch **Add server Mail** here, but not once **Team** is chosen. **Install selected** adds both. The card under **Plugins** says **Only for Payroll**. Payroll loads the skill, and after connecting an account and choosing **read** it calls the tool. Cleo gets neither, also when asked by name. Do the same with a public agent. Add the plugin for Cleo too and remove the one of Payroll. The other stays with its account. Someone who only uses the agent has no **Look for updates** and no bin on the card.
12. Save proof with `app proof mira connections/tools`. Repeat at phone width and in dark mode.

## Gotchas

- The scripted server works only on this throwaway installation or in tests. Real servers need public HTTPS.
- A member who can edit no agent finds no **Add MCP server**. One who can must choose an agent, because only owners and admins see **Every agent**.
- A public agent keeps its account in **Only me**. A private agent uses your account, including when someone shared the agent.
- Reconnecting while a card waits leaves it tied to the previous account. Approving it sends nothing.
