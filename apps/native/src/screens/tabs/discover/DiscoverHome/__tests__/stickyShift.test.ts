import { stickyShift } from "../components/sticky-shift";

const base = { naturalTop: 500, scrollY: 0, tabBarHeight: 40, revealed: 70 };

describe("stickyShift", () => {
  it("leaves a heading alone until the tab bar reaches it", () => {
    expect(stickyShift(base)).toBe(0);
    expect(stickyShift({ ...base, scrollY: 390 })).toBe(0);
  });

  it("moves a pinned heading down by the whole row that came back", () => {
    expect(stickyShift({ ...base, scrollY: 900 })).toBe(70);
  });

  it("adds nothing while the row is hidden", () => {
    expect(stickyShift({ ...base, scrollY: 900, revealed: 0 })).toBe(0);
  });

  it("moves a heading only as far as the row overlaps it", () => {
    // The tab bar's bottom edge is at 430 + 40 + 70 = 540, 40 past the heading.
    expect(stickyShift({ ...base, scrollY: 430 })).toBe(40);
  });
});
