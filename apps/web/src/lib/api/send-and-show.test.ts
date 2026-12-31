import { setTimeout as wait } from "node:timers/promises";
import { QueryClient, queryOptions } from "@tanstack/react-query";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { sendAndShow } from "./send-and-show.ts";

/** What the server knows, and how often it was asked. */
let stored: string;
let asked: number;
let client: QueryClient;
const name = queryOptions({
  queryKey: ["name"],
  queryFn: () => {
    asked += 1;
    return stored;
  },
});

beforeEach(async () => {
  stored = "Ana";
  asked = 0;
  client = new QueryClient();
  await client.query(name);
});

const loadSlowly = async () => {
  await wait(20);
  return "Sam";
};
/** Saves a name, and `meanwhile` happens before its answer is here. */
const save = (to: string, meanwhile: () => Promise<void> = () => Promise.resolve()) =>
  sendAndShow(client, name, async () => {
    await meanwhile();
    stored = to;
    return `${to}, as saved`;
  });
const shown = () => client.getQueryData(name.queryKey);

it("shows the answer without asking again", async () => {
  expect(await save("Alex")).toBe("Alex, as saved");
  expect(shown()).toBe("Alex, as saved");
  expect(asked).toBe(1);
  expect(client.getQueryState(name.queryKey)?.isInvalidated).toBe(false);
});

it("asks again when something else arrived meanwhile", async () => {
  const answer = await save("Alex", async () => {
    client.setQueryData(name.queryKey, "Sam");
  });
  expect(answer).toBe("Alex, as saved");
  expect(shown()).toBe("Sam");
  expect(client.getQueryState(name.queryKey)?.isInvalidated).toBe(true);
});

it("asks again when a list is still on its way", async () => {
  const loading = client.query({ ...name, queryFn: loadSlowly });
  await save("Alex");
  expect(shown()).toBe("Ana");
  expect(client.getQueryState(name.queryKey)?.isInvalidated).toBe(true);
  await loading;
});

it("asks again when it is gone by then", async () => {
  const gone = { ...name, queryFn: () => Promise.reject(new Error("Gone")) };
  await save("Alex", async () => {
    await expect(client.query(gone)).rejects.toThrow("Gone");
  });
  expect(shown()).toBe("Ana");
  expect(client.getQueryState(name.queryKey)?.isInvalidated).toBe(true);
});

it("shows nothing of a change that was refused", async () => {
  const refused = sendAndShow(client, name, () => Promise.reject(new Error("Refused")));
  await expect(refused).rejects.toThrow("Refused");
  expect(shown()).toBe("Ana");
  expect(client.getQueryState(name.queryKey)?.isInvalidated).toBe(false);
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
