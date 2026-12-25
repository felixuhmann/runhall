import { QueryClientProvider } from "@tanstack/react-query";
import { NuqsAdapter } from "nuqs/adapters/react-router/v8";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { App } from "@/app";
import { createClient } from "@/lib/queries";
import "./index.css";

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
          <App />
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
