import { describe, expect, it } from "vite-plus/test";
import { labelChange, labelsWith } from "@/features/labels/model/labels";

describe("labels", () => {
  it("offers a label that the list does not have yet", () => {
    const [bug, new_] = [
      { id: "1", name: "Bug" },
      { id: "2", name: "New" },
    ];
    expect(labelsWith([bug], [bug, new_])).toEqual([bug, new_]);
  });

  it("tells a label that was put on from one that was taken away", () => {
    expect(labelChange(["1"], ["1", "2"])).toEqual({ property: "label", labelId: "2", isOn: true });
    expect(labelChange(["1", "2"], ["2"])).toEqual({
      property: "label",
      labelId: "1",
      isOn: false,
    });
  });
});
