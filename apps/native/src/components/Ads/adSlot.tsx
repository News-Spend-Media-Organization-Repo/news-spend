import { View } from "react-native";

import { Text } from "../heroui/text";

/** As big as a story's photo, for an advertiser's logo standing in for one. */
export const AD_PHOTO_SIZE = 104;

/**
 * Google's own picture view, two over the 120 its checker asks for on each
 * side. At exactly 120 an iPhone 17 Pro still failed: frames are floats and can
 * land a hair under.
 */
export const AD_MEDIA_SIZE = 122;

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

/**
 * What a slot shows before anything has filled it. As tall as an ad with a
 * square picture, the usual kind, so the stories below stay where they are.
 */
export function AdPlaceholder() {
  return (
    <View
      className="flex-row items-center gap-3.5"
      style={{ padding: ASSET_INSET }}
      testID="ad-placeholder"
    >
      <View
        className="rounded-xl bg-[#F3F6F8]"
        style={{ height: AD_MEDIA_SIZE, width: AD_MEDIA_SIZE }}
        testID="ad-placeholder-photo"
      />
      <Text className="text-[#5C5C66] text-[13px]">Advertisement</Text>
    </View>
  );
}
