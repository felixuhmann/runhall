import { QueryClientProvider } from "@tanstack/react-query";
import { NuqsAdapter } from "nuqs/adapters/react-router/v8";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { App } from "@/app/app";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { createClient } from "./query-client.ts";
import "@/index.css";

const el = document.querySelector("#root");
if (!el) {
  throw new Error("Missing root");
}
const client = createClient();
// Only this kind of router can hold a navigation back while a draft is unsaved.
const router = createBrowserRouter([
  {
    path: "*",
    element: (
      <NuqsAdapter>
        <QueryClientProvider client={client}>
          <TooltipProvider>
            <App />
          </TooltipProvider>
          {/* Below the bar, where the title and what can be done stand. */}
          <Toaster position="top-center" offset={{ top: 64 }} mobileOffset={{ top: 64 }} />
        </QueryClientProvider>
      </NuqsAdapter>
    ),
  },
]);
createRoot(el).render(
  <StrictMode>
    <RouterProvider router={router} useTransitions={false} />
  </StrictMode>,
);
