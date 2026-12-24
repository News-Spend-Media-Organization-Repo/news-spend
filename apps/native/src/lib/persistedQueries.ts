import { defaultShouldDehydrateQuery, type Query } from "@tanstack/react-query";

import { orpc } from "./orpc";

const BOOKING_DETAILS_PATH = orpc.events.bookingDetails.queryKey()[0];

function samePath(left: unknown, right: unknown): boolean {
  return (
    Array.isArray(left) &&
    Array.isArray(right) &&
    left.length === right.length &&
    left.every((part, index) => part === right[index])
  );
}

/** Keep the buyer's name and email out of the on-disk query cache. */
export function shouldPersistQuery(query: Query): boolean {
  return (
    defaultShouldDehydrateQuery(query) &&
    !samePath(query.queryKey[0], BOOKING_DETAILS_PATH)
  );
}
