import { QueryClientProvider } from "@tanstack/react-query";
import { NuqsAdapter } from "nuqs/adapters/react-router/v8";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "@/app";
import { createClient } from "@/lib/queries";
import "./index.css";

const el = document.querySelector("#root");
if (!el) {
  throw new Error("Missing root");
}
createRoot(el).render(
  <StrictMode>
    <BrowserRouter useTransitions={false}>
      <NuqsAdapter>
        <QueryClientProvider client={createClient()}>
          <App />
        </QueryClientProvider>
      </NuqsAdapter>
    </BrowserRouter>
  </StrictMode>,
);
