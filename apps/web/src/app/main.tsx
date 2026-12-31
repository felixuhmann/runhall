import { QueryClientProvider } from "@tanstack/react-query";
import { NuqsAdapter } from "nuqs/adapters/react-router/v8";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { App } from "@/app/app";
import { Hints } from "@/components/common/hint";
import { Toaster } from "@/components/ui/sonner";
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
          <Hints>
            <App />
          </Hints>
          {/* Below the bar and the row of buttons under it. A message stays while the mouse rests on it,
              so on a button it would keep the button covered. */}
          <Toaster position="top-center" offset={{ top: 104 }} mobileOffset={{ top: 104 }} />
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
