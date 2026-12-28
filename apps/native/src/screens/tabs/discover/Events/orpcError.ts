import { isDefinedError, type ORPCError } from "@orpc/client";

/**
 * `isDefinedError` narrows a typed error; a caught value is `unknown`, which
 * narrows to `never`. This keeps the code readable after the guard.
 */
export function isDefinedOrpcError(
  error: unknown
): error is ORPCError<string, unknown> {
  return isDefinedError(error);
}
