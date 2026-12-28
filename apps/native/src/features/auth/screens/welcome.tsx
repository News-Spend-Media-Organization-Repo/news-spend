import { useNavigation } from "@react-navigation/native";
import { Image } from "expo-image";
import { View } from "react-native";
import { Button } from "#/components/heroui/button";
import ConfirmAsGuest from "#/components/heroui/confirm-as-guest";
import { Screen } from "#/components/heroui/screen";
import { useMarkInteractive } from "#/hooks/useMarkInteractive";

const Welcome = () => {
  const navigation = useNavigation("Welcome");

  // Static screen: interactive as soon as it renders.
  useMarkInteractive(true);

  return (
    <Screen
      className="px-6"
      preset="fixed"
      // The button stack is bottom-anchored, and the window is edge-to-edge —
      // without this the last button ("Continue as a guest") sits under the
      // Android navigation bar.
      safeAreaEdges={["bottom"]}
      // On the root, not on `className`. The safe-area insets are applied as
      // padding to the root container, whose background is otherwise white, so
      // a colour set on the inner child leaves the inset strip uncoloured.
      screenClassName="bg-linear-to-b from-[#FBBF24] via-[#FEF3C7] to-white"
      statusBarStyle="dark"
    >
      <View className="flex-2 items-center justify-center">
        <Image
          contentFit="contain"
          source={require("#/images/welcome-logo.png")}
          style={{
            width: 330,
            height: 330,
          }}
        />
      </View>

      <View className="flex-1 gap-4">
        <Button
          animation={{
            highlight: {
              backgroundColor: { value: "#000000" },
              opacity: { value: [0, 0.08] },
            },
          }}
          className="bg-accent"
          onPress={() =>
            navigation.navigate("TOS", {
              goto: "SignIn",
            })
          }
        >
          <Button.Label className="text-accent-foreground">
            Sign In
          </Button.Label>
        </Button>

        <Button
          className="border border-[#F59E0B] bg-white"
          onPress={() =>
            navigation.navigate("TOS", {
              goto: "SignUp",
            })
          }
        >
          <Button.Label className="text-[#111827]">Create Account</Button.Label>
        </Button>

        <ConfirmAsGuest
          trigger={
            <Button variant="ghost">
              <Button.Label
                className="text-s-500"
                // fontSize="$3" fontWeight="700"
              >
                Continue as a guest
              </Button.Label>
            </Button>
          }
        />
      </View>
    </Screen>
  );
};

export default Welcome;
