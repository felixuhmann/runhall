import { expect, it } from "vite-plus/test";
import { describeUse, isWatched, minutesLeft } from "./desktop.ts";

const driver = { name: "Ana", isYou: false, remainingMs: 90_000 };
const recording = { id: "task", milliseconds: 1000, actions: 2, isOver: false };

it("asks before it shows the desktop that everyone shares", () => {
  expect(isWatched({ isPublic: false }, "desk", null)).toBe(true);
  expect(isWatched({ isPublic: true }, "desk", null)).toBe(false);
  expect(isWatched({ isPublic: true }, "desk", "other")).toBe(false);
  expect(isWatched({ isPublic: true }, "desk", "desk")).toBe(true);
});

it("says who uses the computer, and first of all that someone records", () => {
  expect(describeUse({ driver: null, recording: null })).toBeNull();
  expect(describeUse({ driver, recording: null })).toBe("Ana has control");
  const you = { ...driver, isYou: true };
  expect(describeUse({ driver: you, recording: null })).toBe("You have control");
  expect(describeUse({ driver: you, recording })).toBe("You are recording a task");
  expect(describeUse({ driver: null, recording: { ...recording, isOver: true } })).toBe(
    "Your recording waits for Done",
  );
});

it("rounds the time that is left up", () => {
  expect(minutesLeft(driver)).toBe(2);
  expect(minutesLeft({ ...driver, remainingMs: 0 })).toBe(1);
});
