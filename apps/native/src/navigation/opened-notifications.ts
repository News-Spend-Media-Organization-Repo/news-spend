import type { NotificationResponse } from "expo-notifications";

import { load, save } from "#/utils/storage";

const STORAGE_KEY = "notifications:opened";

/** Only recent taps can come back, so a short list is enough. */
const REMEMBERED = 20;

/**
 * Records a tapped notification as opened. Returns false when it already was.
 *
 * Android keeps the notification that first started the app and hands it over
 * again whenever it rebuilds the screen, so the last response can be one that
 * was opened long ago. The list is stored because that happens after the
 * process was killed. The date is part of the key because a repeating
 * notification reuses its identifier.
 */
export function claimNotification({ notification }: NotificationResponse) {
  const key = `${notification.request.identifier}:${notification.date}`;
  const stored = load<string[]>(STORAGE_KEY);
  const opened = Array.isArray(stored) ? stored : [];

  if (opened.includes(key)) {
    return false;
  }

  save(STORAGE_KEY, [...opened, key].slice(-REMEMBERED));
  return true;
}
