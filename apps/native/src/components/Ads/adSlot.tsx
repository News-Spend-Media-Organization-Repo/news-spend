import { View } from "react-native";

import { Text } from "../heroui/text";

/**
 * As big as a story's photo, so an ad lines up with the stories around it.
 *
 * Google will not serve video to a picture under 120 in either dimension, and
 * its ad checker warns about the size. The owner chose the matching row over
 * video ads (December 2026), so that warning is expected.
 */
export const AD_PHOTO_SIZE = 104;

/**
 * Keeps every asset strictly inside the ad view instead of flush against its
 * edges, with one point of margin on every side.
 *
 * It is applied to a WRAPPER inside the NativeAdView, never as `padding` on
 * the NativeAdView itself. The library insets its native GADNativeAdView by
 * that padding while Yoga still lays the children out as if it had not, so
 * every asset lands one point to the right and below where it should: a
 * 416pt container holds a 414pt native view whose content runs to x=415.
 * Measured on device frames, the call-to-action and body ended at 415 in a
 * 414-wide view, which is exactly AdMob's "advertiser assets outside native
 * ad view". Padding on a plain wrapper is ordinary layout and moves nothing
 * out of bounds.
 */
export const ASSET_INSET = 1;

/** What a slot shows before anything has filled it, the size of the ad. */
export function AdPlaceholder() {
  return (
    <View
      className="flex-row items-center gap-3.5"
      style={{ padding: ASSET_INSET }}
      testID="ad-placeholder"
    >
      <View
        className="rounded-xl bg-[#F3F6F8]"
        style={{ height: AD_PHOTO_SIZE, width: AD_PHOTO_SIZE }}
      />
      <Text className="text-[#5C5C66] text-[13px]">Advertisement</Text>
    </View>
  );
}
