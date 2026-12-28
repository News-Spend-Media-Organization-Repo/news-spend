/**
 * Flattens an infinite query's pages into one list.
 *
 * The persisted query cache is written with `JSON.stringify`, which has no
 * `undefined`, so anything absent there comes back as `null`. Dropping a bad
 * page keeps it from crashing the screen or leaving holes in the list.
 */
export const flattenPages = <Page, Item>(
  pages: readonly (Page | null | undefined)[] | undefined,
  pick: (page: Page) => readonly Item[] | undefined
): Item[] =>
  pages?.flatMap((page) => (page == null ? [] : (pick(page) ?? []))) ?? [];
