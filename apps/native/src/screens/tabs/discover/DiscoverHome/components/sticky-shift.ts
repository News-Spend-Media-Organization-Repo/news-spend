type StickyShiftInput = {
  /** Where the heading sits in the scrolled content when nothing pins it. */
  naturalTop: number;
  /** How far the list has scrolled. */
  scrollY: number;
  tabBarHeight: number;
  /** How much of the row above the tab bar is showing. */
  revealed: number;
};

/**
 * The list pins a heading right below the tab bar. When the row above the tab
 * bar slides back in, the tab bar moves down over the heading; this is how much
 * further down the heading has to go to stay in view.
 */
export function stickyShift({
  naturalTop,
  scrollY,
  tabBarHeight,
  revealed,
}: StickyShiftInput): number {
  "worklet";
  const pinnedTop = scrollY + tabBarHeight;
  return Math.max(0, pinnedTop + revealed - Math.max(naturalTop, pinnedTop));
}
