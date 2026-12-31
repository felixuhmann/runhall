import { agentInput } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { faceName, faces, findFaces } from "./faces.ts";

it("offers only faces that an agent can have, each once and with a name", () => {
  expect(faces.filter(({ face }) => !agentInput.shape.face.safeParse(face).success)).toEqual([]);
  expect(faces.filter(({ name }) => !name)).toEqual([]);
  expect(new Set(faces.map(({ face }) => face)).size).toBe(faces.length);
});

it("finds a face by any of its words", () => {
  expect(findFaces("")).toHaveLength(faces.length);
  expect(findFaces(" Payroll ")).toEqual(["🧮"]);
  expect(findFaces("bird night")).toEqual(["🦉"]);
  expect(findFaces("nothing like this")).toEqual([]);
});

it("takes an emoji that is not in the list", () => {
  expect(findFaces("🦩")).toEqual(["🦩"]);
  expect(faceName("🦩")).toBe("🦩");
});
