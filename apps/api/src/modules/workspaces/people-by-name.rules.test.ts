import { expect, it } from "vite-plus/test";
import { namingIn, peopleCalled } from "./people-by-name.rules.ts";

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

it("names people after an @, and says which name is not clear", () => {
  const people = ["Ana Rivera", "Ana", "Jay Park", "Jay Fox", "Zoé (Ext.)"].map((name) => ({
    userId: name,
    name,
  }));
  const read = (text: string) => namingIn(text, people);
  expect(read("@Ana, @ana rivera's and (@Zoé (Ext.)): done")).toEqual({
    body: "<person:Ana>, <person:Ana Rivera>'s and (<person:Zoé (Ext.)>): done",
    unclear: [],
  });
  expect(read("@zoé and @Jay Fox")).toEqual({
    body: "<person:Zoé (Ext.)> and <person:Jay Fox>",
    unclear: [],
  });
  expect(read("Ask @jay.").unclear).toEqual(["jay"]);
  for (const words of ["Ana", "me@ana.example", "@Anabel", "@types/node", "@ Ana", "@"]) {
    expect(read(words)).toEqual({ body: words, unclear: [] });
  }
});
