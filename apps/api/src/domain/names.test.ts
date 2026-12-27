import { expect, it } from "vite-plus/test";
import { peopleCalled } from "./names.ts";

it("finds people by their name or their first name, and nobody by an empty one", () => {
  const people = ["Sam", "Sam Fox", "Jay Park", "Jay Fox", "Ana  Rivera"].map((name) => ({ name }));
  const called = (name: string) => peopleCalled(people, name).map((person) => person.name);
  expect(called(" sam ")).toEqual(["Sam"]);
  expect(called("SAM FOX")).toEqual(["Sam Fox"]);
  expect(called("ana")).toEqual(["Ana  Rivera"]);
  expect(called("jay")).toEqual(["Jay Park", "Jay Fox"]);
  for (const nobody of ["Fox", "Ja", "Kim", "", "  "]) {
    expect(called(nobody)).toEqual([]);
  }
});
