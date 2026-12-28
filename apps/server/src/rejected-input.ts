const REDACTED = "[REDACTED]";
const SENSITIVE_KEY_RE = /password|secret|token|authorization|cookie|otp|pin/i;

function redact(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redact);
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        SENSITIVE_KEY_RE.test(key) ? REDACTED : redact(entry),
      ])
    );
  }
  return value;
}

/**
 * Pull the schema `issues` and offending input out of a validation failure.
 *
 * oRPC surfaces input/output validation as an ORPCError whose `cause` is a
 * ValidationError carrying both. The default `{ err }` log keeps the top-level
 * message ("Input validation failed") but drops exactly what was wrong and
 * what was sent, which is what a failure like API-B needs to be diagnosable.
 */
function validationDetails(
  error: unknown
): { validationIssues: unknown; invalidData: unknown } | undefined {
  if (!error || typeof error !== "object") {
    return;
  }
  const cause = (error as { cause?: unknown }).cause;
  if (!cause || typeof cause !== "object") {
    return;
  }
  if (!("issues" in cause && "invalidData" in cause)) {
    return;
  }
  const details = cause as { issues: unknown; invalidData: unknown };
  return {
    validationIssues: details.issues,
    invalidData: redact(details.invalidData),
  };
}

/** The one call whose input carries a name and phone the buyer typed. */
const CHECKOUT_PATH = "events.checkout";

/** Checkout input without the booking; whole if it has no fields to pick from. */
function withoutBooking(input: unknown): unknown {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return REDACTED;
  }
  return "booking" in input ? { ...input, booking: REDACTED } : input;
}

/**
 * The error as a checkout may log it. A copy, because the response and Sentry
 * use the original: its cause holds the rejected input, and a JSON parse error
 * quotes the word it stopped at.
 */
function checkoutError(
  error: unknown,
  details: ReturnType<typeof validationDetails>
): unknown {
  if (error instanceof SyntaxError) {
    return new SyntaxError("Malformed request body");
  }
  if (!(details && error instanceof Error)) {
    return error;
  }
  return Object.create(Object.getPrototypeOf(error), {
    ...Object.getOwnPropertyDescriptors(error),
    cause: { value: undefined },
  });
}

export type HandlerErrorLog = {
  err: unknown;
  validationIssues?: unknown;
  invalidData?: unknown;
};

/** What to log for an error that escaped the procedure at `path`. */
export function handlerErrorLog(
  error: unknown,
  path: readonly string[]
): HandlerErrorLog {
  const details = validationDetails(error);
  if (path.join(".") !== CHECKOUT_PATH) {
    return { err: error, ...details };
  }
  return {
    err: checkoutError(error, details),
    ...(details && {
      validationIssues: details.validationIssues,
      invalidData: withoutBooking(details.invalidData),
    }),
  };
}
