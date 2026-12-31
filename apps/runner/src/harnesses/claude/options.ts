import type { Options } from "@anthropic-ai/claude-agent-sdk";
import type { Host } from "../../system/host.ts";
import { signInOf } from "./account.ts";

/** What cannot work here. Everything else of Claude Code stays on and asks as it always does. */
export const DISALLOWED = [
  "Monitor",
  "TaskStop",
  "CronCreate",
  "CronDelete",
  "CronList",
  "ScheduleWakeup",
  "RemoteTrigger",
  "Workflow",
  "EnterWorktree",
  "ExitWorktree",
  "AskUserQuestion",
  "EnterPlanMode",
  "ExitPlanMode",
  "ListAgents",
  "SendMessage",
  "SendToProject",
  "SendToProjectContext",
  "PushNotification",
  "SendUserFile",
  "Agent",
  "Task",
];

/** How Claude Code runs here, with a model or without. */
export const optionsFor = async (host: Host, program: string) =>
  ({
    pathToClaudeCodeExecutable: program,
    permissionMode: "default",
    settingSources: [],
    settings: await signInOf(host),
    settingsDelivery: "initialize",
    strictMcpConfig: true,
    env: {
      ...host.env,
      PATH: host.path,
      CLAUDE_AGENT_SDK_CLIENT_APP: "runhall",
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
      CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
      // It would answer again in another way, and could run a call twice.
      CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: "1",
    },
  }) satisfies Options;
