import { rowsWithLine } from "../categories/feedOrder";

const story = (id: string) => ({ id });
const ad = (id: string) => ({ id, _type: "ad" });
const section = (_type: string) => ({ id: _type, _type });

describe("rowsWithLine", () => {
  it("draws a line between plain rows, but not under the last one", () => {
    expect([...rowsWithLine([story("s1"), ad("a1"), story("s2")])]).toEqual([
      "s1",
      "a1",
    ]);
  });

  it.each([
    "events",
    "books",
    "relatedNews",
  ])("draws none beside the %s section", (type) => {
    expect([
      ...rowsWithLine([story("s1"), section(type), story("s2"), story("s3")]),
    ]).toEqual(["s2"]);
  });
});
