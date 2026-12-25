export const BOOKS_PLACEMENT = "homepage-trending-books";
export const BOOK_WIDTH = 104;
export const BOOK_GAP = 14;

const EDGE = 16;

/**
 * The books to record as seen when the Books section scrolls on screen: the
 * covers that fit completely. The strip is nested in the feed, so its own list
 * would call covers visible as soon as they mounted (see
 * `relatedArticlesSeenOnArrival`).
 */
export function booksSeenOnArrival<Book>(
  books: Book[],
  windowWidth: number
): Book[] {
  const fit = Math.floor(
    (windowWidth - EDGE + BOOK_GAP) / (BOOK_WIDTH + BOOK_GAP)
  );
  return books.slice(0, Math.max(1, fit));
}
