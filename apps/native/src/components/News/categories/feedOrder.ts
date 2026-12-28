const SECTIONS = new Set(["events", "books", "relatedNews"]);

/**
 * The rows with a line under them: every one that has another plain row below
 * it. A section stands on a band of its own, which already separates it.
 */
export function rowsWithLine(
  rows: { id?: string | null; _type?: string }[]
): ReadonlySet<string> {
  const isPlain = ({ _type }: { _type?: string }) =>
    !(_type && SECTIONS.has(_type));

  return new Set(
    rows.flatMap((row, index) => {
      const next = rows[index + 1];
      return row.id && next && isPlain(row) && isPlain(next) ? [row.id] : [];
    })
  );
}
