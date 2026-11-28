import { flattenPages } from "#/utils/flattenPages";

describe("flattenPages", () => {
  it("flattens every page", () => {
    expect(
      flattenPages([{ docs: [1, 2] }, { docs: [3] }], (page) => page.docs)
    ).toEqual([1, 2, 3]);
  });

  it("skips a null page left by the persisted cache", () => {
    expect(flattenPages([{ docs: [1] }, null], (page) => page.docs)).toEqual([
      1,
    ]);
  });

  it("returns an empty list when there are no pages", () => {
    expect(
      flattenPages(undefined, (page: { docs: number[] }) => page.docs)
    ).toEqual([]);
  });
});
