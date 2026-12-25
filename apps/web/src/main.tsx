import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NuqsAdapter } from "nuqs/adapters/react-router/v7";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import "./index.css";
const client = new QueryClient();
const el = document.querySelector("#root");
if (!el) {
  throw new Error("Missing root");
}
createRoot(el).render(
  <StrictMode>
    <BrowserRouter>
      <NuqsAdapter>
        <QueryClientProvider client={client}>{null}</QueryClientProvider>
      </NuqsAdapter>
    </BrowserRouter>
  </StrictMode>,
);
