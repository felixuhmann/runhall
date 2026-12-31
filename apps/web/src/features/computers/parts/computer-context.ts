import { createContext } from "react";

export interface Place {
  conversationId: string;
  agent: { id: string; name: string };
}

export type View = Place & { reason?: string };

export const ComputerContext = createContext<{
  open: (view: View) => void;
  current: View | null;
  watched: string | null;
  setWatched: (id: string) => void;
} | null>(null);
