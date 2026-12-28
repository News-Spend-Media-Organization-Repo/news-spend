import { type ReactNode, useState } from "react";
import { View } from "react-native";

/**
 * An ad's place in the feed. When neither Google nor a partner has an ad for
 * it, it takes no space, so no gap is left between the stories.
 */
export function AdRow({
  children,
  line,
}: {
  children: ReactNode;
  line: ReactNode;
}) {
  const [empty, setEmpty] = useState(false);

  return (
    <>
      <View className={empty ? "px-4" : "px-4 py-3.5"}>
        <View
          onLayout={({ nativeEvent }) =>
            setEmpty(nativeEvent.layout.height === 0)
          }
          testID="ad-row-content"
        >
          {children}
        </View>
      </View>
      {empty ? null : line}
    </>
  );
}
