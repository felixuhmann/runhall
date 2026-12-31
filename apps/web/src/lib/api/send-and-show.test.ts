import { QueryClient, queryOptions } from "@tanstack/react-query";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { sendAndShow } from "@/lib/queries";

let client: QueryClient;
beforeEach(() => {
  client = new QueryClient();
});

describe("the answer to a change", () => {
  const { queryKey } = queryOptions({
    queryKey: ["text"],
    queryFn: () => Promise.resolve("Loaded"),
  });
  const text = () => client.getQueryData(queryKey);

  it("shows when nothing else arrived", async () => {
    client.setQueryData(queryKey, "Before");
    await sendAndShow(client, { queryKey }, () => Promise.resolve("Saved"));
    expect(text()).toBe("Saved");
  });

  it("replaces nothing that arrived after the app forgot what was there", async () => {
    client.setQueryData(queryKey, "Before");
    await sendAndShow(client, { queryKey }, () => {
      client.removeQueries({ queryKey });
      // As often as before, because the count starts again.
      client.setQueryData(queryKey, "Newer");
      return Promise.resolve("Saved");
    });
    expect(text()).toBe("Newer");
  });

  it("does not come back after the app forgot what was there", async () => {
    client.setQueryData(queryKey, "Before");
    await sendAndShow(client, { queryKey }, () => {
      client.removeQueries({ queryKey });
      return Promise.resolve("Saved");
    });
    expect(text()).toBeUndefined();
  });
});
