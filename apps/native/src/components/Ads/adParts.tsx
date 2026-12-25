import { View } from "react-native";
import { Text } from "../heroui/text";

/** The one button look in the feed. Outlined, because gold means points. */
export const AD_BUTTON =
  "rounded-full border border-p-500 px-4 py-1.5 text-center font-semibold text-[13px] text-p-500";

/** Marks a row as an ad, the same way whoever sold it. */
export function AdBadge() {
  return (
    <Text
      accessibilityLabel="Advertisement"
      className="shrink-0 self-start rounded-[5px] border border-p-100 px-1.5 font-semibold text-p-500 text-xs/[18px]"
    >
      Ad
    </Text>
  );
}

export function AdHeading({ advertiser }: { advertiser?: string | null }) {
  return (
    <View className="flex-row items-center gap-2">
      <AdBadge />
      {advertiser ? (
        <Text className="shrink text-[#5C5C66] text-[13px]" numberOfLines={1}>
          {advertiser}
        </Text>
      ) : null}
    </View>
  );
}
