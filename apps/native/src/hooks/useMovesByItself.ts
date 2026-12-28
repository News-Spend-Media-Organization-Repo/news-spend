import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * Whether something on screen may move without being touched.
 *
 * Not for a reader who has asked their phone for less motion, nor for one
 * using a screen reader, who would have the card they are on moved away.
 */
export function useMovesByItself() {
  const [reducedMotion, setReducedMotion] = useState(false);
  const [screenReader, setScreenReader] = useState(false);

  useEffect(() => {
    let active = true;
    const read = async () => {
      try {
        const [motion, reader] = await Promise.all([
          AccessibilityInfo.isReduceMotionEnabled(),
          AccessibilityInfo.isScreenReaderEnabled(),
        ]);
        if (active) {
          setReducedMotion(motion);
          setScreenReader(reader);
        }
      } catch {
        // Unknown settings read as the usual ones.
      }
    };
    read();

    const subscriptions = [
      AccessibilityInfo.addEventListener("reduceMotionChanged", (on) =>
        setReducedMotion(on)
      ),
      AccessibilityInfo.addEventListener("screenReaderChanged", (on) =>
        setScreenReader(on)
      ),
    ];
    return () => {
      active = false;
      for (const subscription of subscriptions) {
        subscription.remove();
      }
    };
  }, []);

  return !(reducedMotion || screenReader);
}
