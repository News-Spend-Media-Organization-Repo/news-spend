import { NavigationContext } from "@react-navigation/core";
import type { NativeStackNavigationOptions } from "@react-navigation/native-stack";
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { Platform } from "react-native";
import type { SearchBarCommands } from "react-native-screens";

type HeaderSearch = {
  placeholder: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
};

type Navigation = {
  setOptions: (options: NativeStackNavigationOptions) => void;
  addListener: (
    event: "transitionEnd",
    listener: (event: { data: { closing: boolean } }) => void
  ) => () => void;
};

/**
 * Puts the phone's own search field in its header, ready to type in. Returns a
 * function that replaces the text, which the field otherwise keeps to itself.
 */
export function useHeaderSearch(search: HeaderSearch) {
  const navigation = useContext(NavigationContext) as unknown as
    | Navigation
    | undefined;
  const field = useRef<SearchBarCommands>(null);

  // The field is set up once: setting it again would drop what is typed.
  const latest = useRef(search);
  useLayoutEffect(() => {
    latest.current = search;
  });

  const { placeholder } = search;
  useLayoutEffect(() => {
    const clear = () => latest.current.onChange("");

    navigation?.setOptions({
      // Otherwise iOS makes the header see-through and the page starts under it.
      headerTransparent: false,
      headerSearchBarOptions: {
        ref: field,
        placeholder,
        autoCapitalize: "none",
        textColor: "#fff",
        // iOS
        placement: "stacked",
        hideWhenScrolling: false,
        hideNavigationBar: false,
        obscureBackground: false,
        tintColor: "#fff",
        onCancelButtonPress: clear,
        // Android
        autoFocus: true,
        // Off, so the phone's Back leaves the screen in one press.
        disableBackButtonOverride: true,
        hintTextColor: "rgba(255,255,255,0.6)",
        headerIconColor: "#fff",
        onClose: clear,
        onChange: (event) => latest.current.onChange(event.nativeEvent.text),
        onSearchButtonPress: () => latest.current.onSubmit(),
      },
    });
  }, [navigation, placeholder]);

  // iOS has no `autoFocus`, and ignores a focus before the screen has arrived.
  // Once only: coming back from an article should not raise the keyboard.
  const focused = useRef(false);
  useEffect(() => {
    if (Platform.OS !== "ios") {
      return;
    }
    return navigation?.addListener("transitionEnd", ({ data }) => {
      if (!(data.closing || focused.current)) {
        focused.current = true;
        field.current?.focus();
      }
    });
  }, [navigation]);

  return useCallback((text: string) => field.current?.setText(text), []);
}
