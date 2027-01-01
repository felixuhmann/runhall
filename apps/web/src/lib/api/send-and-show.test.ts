import { setTimeout as wait } from "node:timers/promises";
import { QueryClient, QueryObserver, queryOptions } from "@tanstack/react-query";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { Refusal } from "./refusal.ts";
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

it("shows the answer and asks again later when a list is still on its way", async () => {
  const loading = client.query({ ...name, queryFn: loadSlowly });
  await save("Alex");
  await loading;
  expect(shown()).toBe("Alex, as saved");
  expect(client.getQueryState(name.queryKey)?.isInvalidated).toBe(true);
});

it("asks again when it is gone by then", async () => {
  const gone = { ...name, queryFn: () => Promise.reject(new Refusal("not_found")) };
  await save("Alex", async () => {
    await expect(client.query(gone)).rejects.toThrow("not_found");
  });
  expect(shown()).toBe("Ana");
  expect(client.getQueryState(name.queryKey)?.isInvalidated).toBe(true);
});

const fail = () => Promise.reject(new TypeError("Failed to fetch"));
const arrive = async (value: string) => {
  client.setQueryData(name.queryKey, value);
};
/** A read that the server answered before the change, so that it has the old state. */
const readBefore = async () => {
  await wait(5);
  return "Ana";
};
const isOutOfDate = () => client.getQueryState(name.queryKey)?.isInvalidated;

describe("while the screen shows it", () => {
  /** What each load after the first one does. */
  let load: () => Promise<string>;
  beforeEach(() => {
    const observer = new QueryObserver(client, {
      ...name,
      queryFn: () => load(),
      retry: false,
      staleTime: Infinity,
    });
    return observer.subscribe(() => undefined);
  });

  it("keeps the answer when a read from before ends and nothing loads after it", async () => {
    load = readBefore;
    await save("Alex", async () => {
      const reading = client.refetchQueries(name);
      load = fail;
      await reading;
    });
    expect(shown()).toBe("Alex, as saved");
    expect(isOutOfDate()).toBe(true);
  });

  it("keeps the answer when a read from before is on its way and nothing loads after it", async () => {
    load = readBefore;
    const reading = client.refetchQueries(name);
    load = fail;
    await save("Alex");
    await reading;
    await wait(10);
    expect(shown()).toBe("Alex, as saved");
    expect(isOutOfDate()).toBe(true);
  });

  it("keeps the answer when nobody can tell what is newer and nothing loads after it", async () => {
    load = fail;
    await save("Alex", () => arrive("Sam"));
    expect(shown()).toBe("Alex, as saved");
    expect(isOutOfDate()).toBe(true);
  });

  it("shows what loads after it instead of the answer", async () => {
    load = () => Promise.resolve("Kim");
    await save("Alex", () => arrive("Sam"));
    expect(shown()).toBe("Kim");
    expect(isOutOfDate()).toBe(false);
  });

  it("shows no answer when it is gone by then", async () => {
    load = () => Promise.reject(new Refusal("not_found"));
    await save("Alex", () => arrive("Sam"));
    expect(shown()).toBe("Sam");
    expect(client.getQueryState(name.queryKey)?.status).toBe("error");
  });

  it("replaces nothing that arrived while it loaded again", async () => {
    load = async () => {
      client.setQueryData(name.queryKey, "Kim");
      return await fail();
    };
    await save("Alex", () => arrive("Sam"));
    expect(shown()).toBe("Kim");
  });

  it("does not bring back what the app forgot while it loaded again", async () => {
    load = () => {
      client.removeQueries(name);
      return fail();
    };
    await save("Alex", () => arrive("Sam"));
    expect(shown()).toBeUndefined();
  });
});

it("holds the answer for later when only the old state arrived meanwhile", async () => {
  await save("Alex", async () => {
    client.setQueryData(name.queryKey, "Ana");
  });
  expect(shown()).toBe("Alex, as saved");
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
