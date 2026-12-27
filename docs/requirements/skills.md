# Reusable and improving skills

```mermaid
flowchart LR
  A[Install or write skill] --> B[Runs keep their version]
  B --> C[Correction or longer work]
  C --> D[Agent adds a version]
  D --> E[View or undo]
```

## SKILL-1 Install a skill

Draft · Next · [Source](../meetings/2026-12-26/decisions.md#skill)

As a teammate, I want to reuse an existing playbook so teams can bring their own methods.

1. In Connections → Skills, I add a skill from a public GitHub link, by upload or by hand. Before it is installed I see its instructions, every file, which files are scripts and what else it says it needs.
2. A skill is for the team, only mine or for one agent. Nobody else finds mine, and a public agent never uses it. Whoever can edit an agent adds and changes the skills for it alone. They are always on there, and no other agent finds them, even one of the same person. What a public agent learned is its own.
3. I switch a skill on for some agents or for all. An agent loads it when a task matches, and finds other team skills by searching. I start any skill I can see with `/`, with my words after it.
4. A run keeps the version it began with. The next one takes the newest.
5. A skill from GitHub stays at its commit. When there is a newer one, I see what changes before I apply it. To change it myself, I make a copy.
6. An archived skill is no longer used. It can be brought back, and earlier threads still name it.
7. Before a run, show which connections a skill lacks. This follows with [connections](../architecture/agents.md#implementation).
8. An agent with a computer gets the files of a skill it loaded and can run its scripts there. What it changes in that copy stays in the thread and never changes the skill.

## SKILL-2 Improve from outcomes

Draft · Next · [Source](../meetings/2026-12-26/decisions.md#skill)

As a workflow owner, I want skills to learn from corrections and actual results so the same correction sticks.

1. I ask an agent to save something as a skill, or correct how it did its work, and it adds a skill or a version. The thread shows what it learned, with its reason and **View**.
2. After longer work an agent looks back on its own and makes at most one change, usually none. It never holds up my next message. I can switch this off for each agent.
3. What a public agent learns is its own, and whoever can use it can read it. What a private agent learns is mine alone. It never changes a team skill in place and gets a changed copy instead.
4. An agent never saves that a tool is broken, a guess, a password or key, or what is only true for one task.
5. When someone who may edit the agent asks, it changes its own name, instructions and skills.
6. An agent helps me write a new skill in a normal conversation.
7. Replaying a change on earlier examples before it applies is left for later.

## SKILL-3 Roll back learning

Draft · Next · [Source](../meetings/2026-12-26/decisions.md#skill)

As a team lead, I want to undo a bad revision so future jobs recover.

1. Every edit adds a version with its author, the time and what changed, if someone says it. Restoring an old one adds it again as the newest, and the next run uses it.
2. **Undo** beside what an agent learned brings the earlier text back as another version, or archives a skill that did not exist before. If someone has changed it since, nothing is lost and I am led to its versions.
3. Each run and thread still names the version it used, also after an edit or an archive.
4. What an agent learns in a thread that only I see reaches others only after I allowed exactly that text, with its readers before me.
