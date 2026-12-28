/**
 * What a log may say about an error. Never its message: a database error
 * quotes every value of the row, and a Shows error may echo the buyer's input.
 */
export function errorLabel(error: unknown): { name: string; code?: string } {
  if (!(error instanceof Error)) {
    return { name: "unknown" };
  }
  // Drizzle wraps the database error that carries the code.
  for (const source of [error, error.cause]) {
    const code =
      source instanceof Error && "code" in source ? source.code : undefined;
    if (typeof code === "string") {
      return { name: error.name, code };
    }
  }
  return { name: error.name };
}

/**
 * The error to throw for a refused ticket order write. The original is not
 * attached: loggers and Sentry follow `cause`, and it quotes the buyer.
 */
export function orderWriteError(error: unknown): Error {
  return Object.assign(
    new Error("Ticket order write failed"),
    // A bulk update reports plain objects, which have no name or code to keep.
    error instanceof Error ? errorLabel(error) : {}
  );
}

/** Run a ticket order write, replacing an error that would quote the buyer. */
export async function orderWrite<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    throw orderWriteError(error);
  }
}
