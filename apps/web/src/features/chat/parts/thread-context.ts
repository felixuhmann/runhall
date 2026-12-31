import type { Conversation, Task } from "@company/shared";
import { createContext } from "react";

export type Open = (task: Task, from: string) => void;

export const TaskContext = createContext<{
  conversation: Conversation;
  open: Open;
} | null>(null);
