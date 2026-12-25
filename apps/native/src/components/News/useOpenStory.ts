import type { News } from "@news-spend-media/payload/types";
import { useNavigation } from "@react-navigation/native";
import { useCallback } from "react";
import { isAdReady, shouldShowNewsClickAd } from "#/state/adManager";
import { appOpenAdSheetState } from "#/state/appOpenAdState";

/** Opens a story, after an ad when one is due and ready. */
export function useOpenStory() {
  const navigation = useNavigation();

  return useCallback(
    ({ id, slug }: Pick<News, "id" | "slug">, latest?: boolean) => {
      const open = () =>
        navigation.navigate("News", {
          slug,
          id,
          latest, // TODO: fix type
        });

      if (
        shouldShowNewsClickAd() &&
        (isAdReady("news-click-ads") || appOpenAdSheetState.nativeAdReady)
      ) {
        appOpenAdSheetState.open("news-click-ads", open);
      } else {
        open();
      }
    },
    [navigation]
  );
}
