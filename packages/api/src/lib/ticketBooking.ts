const WHITESPACE = /\s+/;
/** Shows' limit for each half of the customer's name. */
const MAX_NAME_PART = 100;

const PHONE_PUNCTUATION = /[\s()[\]-]/g;
const LOCAL_PHONE = /^0\d{10}$/;
const PHONE = /^\+?\d{7,15}$/;

/**
 * The first and last name Shows requires, or null unless both exist. Every
 * word after the first belongs to the last name.
 */
export function splitBookingName(
  name: string
): { firstName: string; lastName: string } | null {
  const [firstName = "", ...rest] = name.trim().split(WHITESPACE);
  const lastName = rest.join(" ");
  if (!(firstName && lastName)) {
    return null;
  }
  if (firstName.length > MAX_NAME_PART || lastName.length > MAX_NAME_PART) {
    return null;
  }
  return { firstName, lastName };
}

/** A phone number Shows can use, or null. Local numbers become +234. */
export function normalizeBookingPhone(value: string): string | null {
  const phone = value.replace(PHONE_PUNCTUATION, "");
  if (LOCAL_PHONE.test(phone)) {
    return `+234${phone.slice(1)}`;
  }
  return PHONE.test(phone) ? phone : null;
}
