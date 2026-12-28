import { useNavigation, useRoute } from "@react-navigation/native";
import { useMutation } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Checkbox } from "heroui-native/checkbox";
import { ControlField } from "heroui-native/control-field";
import { LinkButton } from "heroui-native/link-button";
import { useState } from "react";
import { View } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import { Button } from "#/components/heroui/button";
import { Text } from "#/components/heroui/text";
import { toast } from "#/components/heroui/toast";
import { authClient } from "#/lib/authClient";
import { hydrateAuth } from "#/state/auth";

export default function TOS() {
  const navigation = useNavigation("TOS");
  const [checked, setChecked] = useState(false);
  const route = useRoute("TOS");

  const anonymousSignInMutation = useMutation({
    mutationFn: async () => {
      const response = await authClient.signIn.anonymous();

      if (response.error) {
        throw new Error("Failed to sign in anonymously");
      }

      await hydrateAuth();
    },
    onSuccess: () => {
      toast.success("Signed in as a guest");
    },
    onError: () => {
      toast.error("Failed to sign in as a guest");
    },
  });

  const onConfirm = () => {
    const { goto } = (route.params as { goto?: string }) || {};
    // Guideline 1.2 requires the agreement before registering *or* logging in,
    // so both "SignUp" and "SignIn" enter through this gate. No goto means the
    // guest path, which agrees here and then signs in anonymously.
    if (goto === "SignUp" || goto === "SignIn") {
      navigation.replace(goto);
    } else {
      anonymousSignInMutation.mutate();
    }
  };

  return (
    <View className="flex-1 items-center justify-center bg-black/60 px-6">
      <Animated.View
        className="w-full max-w-sm items-center gap-4 rounded-3xl bg-white p-6"
        entering={ZoomIn.springify().damping(16)}
      >
        <Image
          accessibilityLabel="NewsSpend"
          contentFit="contain"
          source={require("#/images/welcome-logo.png")}
          style={{ width: 88, height: 88 }}
        />
        <Text className="text-center font-bold text-[#111827] text-xl">
          Before you continue
        </Text>

        <View className="w-full rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-4">
          <ControlField
            className="items-start"
            isSelected={checked}
            onSelectedChange={setChecked}
          >
            <ControlField.Indicator className="">
              <Checkbox className="mt-0.5 rounded-sm border border-field-border bg-white" />
            </ControlField.Indicator>
            <View className="flex-1 flex-row flex-wrap items-center">
              <Text className="text-[16px] text-muted">I agree to the </Text>
              <LinkButton
                onPress={() => navigation.navigate("TermsOfUse")}
                size="sm"
              >
                <LinkButton.Label className="text-s-500 underline">
                  Terms of Service
                </LinkButton.Label>
              </LinkButton>
              <Text className="text-[16px] text-muted"> and </Text>
              <LinkButton
                onPress={() => navigation.navigate("PrivacyPolicy")}
                size="sm"
              >
                <LinkButton.Label className="text-s-500 underline">
                  Privacy Policy
                </LinkButton.Label>
              </LinkButton>
            </View>
          </ControlField>
        </View>

        <Button
          className="w-full"
          isDisabled={!checked || anonymousSignInMutation.isPending}
          onPress={onConfirm}
        >
          <Button.Label>
            {anonymousSignInMutation.isPending ? "Loading..." : "Proceed"}
          </Button.Label>
        </Button>
        <Button
          className="w-full"
          onPress={() => navigation.goBack()}
          variant="ghost"
        >
          <Button.Label className="text-muted">Not now</Button.Label>
        </Button>
      </Animated.View>
    </View>
  );
}
