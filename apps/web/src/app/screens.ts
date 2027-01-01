import { lateScreen } from "./late-screen.tsx";

// Only screens that bring much of their own, as the chat and the charts. Loading every screen this way
// made the first one slower: docs/architecture/code-structure.md says by how much.
export const AgentScreen = lateScreen(
  "Agent",
  async () => (await import("@/features/chat/screens/agent")).AgentScreen,
);
export const ThreadScreen = lateScreen(
  "Thread",
  async () => (await import("@/features/chat/screens/agent")).ThreadScreen,
);
export const SalesReportsScreen = lateScreen(
  "Reports",
  async () => (await import("@/features/sales-reports/screens/sales-reports")).SalesReportsScreen,
);
export const Spending = lateScreen(
  "Spending",
  async () => (await import("@/features/usage/screens/spending")).Spending,
);
export const YourUsage = lateScreen(
  "Your usage",
  async () => (await import("@/features/usage/screens/your-usage")).YourUsage,
);
