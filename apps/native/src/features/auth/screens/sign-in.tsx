import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigation } from "@react-navigation/native";
import { LinkButton } from "heroui-native/link-button";
import { Spinner } from "heroui-native/spinner";
import { useState } from "react";
import { FormProvider, type SubmitHandler, useForm } from "react-hook-form";
import { Alert, Keyboard, View } from "react-native";
import { z } from "zod";
import { Button } from "#/components/heroui/button";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";
import FormInput from "#/components/heroui/text-input";
import { toast } from "#/components/heroui/toast";
import {
  hasBiometricSignIn,
  isBiometricSignInAvailable,
  readBiometricSignInCredentials,
  removeBiometricSignIn,
} from "../biometricSignIn";
import useLogin from "../hooks/useLogin";

const schema = z.object({
  email: z
    .string("Enter an email")
    .trim()
    .min(1, "Email cannot be empty")
    .check(z.email({ message: "Invalid email" })),
  password: z.string("Enter a password").min(1, "Password is required"),
});

const defaultValues = {
  email: "rickpd@hotmail.red",
  password: "123456qwerty",
};

export type LoginInput = z.input<typeof schema>;

export default function SignIn() {
  const navigation = useNavigation();
  const [biometricEnabled, setBiometricEnabled] = useState(() =>
    hasBiometricSignIn()
  );
  const biometricAvailable = isBiometricSignInAvailable();
  const [biometricLoading, setBiometricLoading] = useState(false);
  const loginMutation = useLogin({
    onBiometricEnabled: () => setBiometricEnabled(true),
    onBiometricDisabled: () => setBiometricEnabled(false),
  });
  const [serverError, setServerError] = useState<string | null>(null);
  const formMethods = useForm<LoginInput>({
    resolver: zodResolver(schema),
    defaultValues: __DEV__ ? defaultValues : undefined,
  });

  const { handleSubmit } = formMethods;

  const onSubmit: SubmitHandler<LoginInput> = (data) => {
    setServerError(null);
    Keyboard.dismiss();
    loginMutation.mutate(data, {});
  };

  const onBiometricSignIn = async () => {
    if (!(biometricEnabled && biometricAvailable) || biometricLoading) {
      return;
    }

    setBiometricLoading(true);
    try {
      const result = await readBiometricSignInCredentials();
      if (result.status === "ready") {
        Keyboard.dismiss();
        loginMutation.mutate({
          ...result.credentials,
          isBiometric: true,
        });
        return;
      }
      if (result.status === "cancelled") {
        return;
      }
      if (result.status === "invalidated" || result.status === "not-enabled") {
        setBiometricEnabled(false);
        toast.error("Set up biometric sign-in again", {
          description:
            "Use your email and password to sign in and enable it again.",
        });
        return;
      }
      if (result.status === "unavailable") {
        toast.error("Biometric sign-in is unavailable", {
          description: "Continue using your email and password.",
        });
        return;
      }
      toast.error("Biometric sign-in failed", {
        description: "Continue using your email and password.",
      });
    } finally {
      setBiometricLoading(false);
    }
  };

  const onRemoveBiometricSignIn = () => {
    Alert.alert(
      "Remove saved sign-in?",
      "Your saved login will be removed from this phone. You can still use your email and password.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            try {
              await removeBiometricSignIn();
              toast("Biometric sign-in removed");
            } catch {
              toast.error("Couldn't remove the saved sign-in", {
                description: "Try again or use your email and password.",
              });
            } finally {
              setBiometricEnabled(false);
            }
          },
        },
      ]
    );
  };

  return (
    <Screen className="px-6 pt-4" safeAreaEdges={["bottom"]}>
      <Text className="mt-7 mb-11 max-w-75 font-bold text-3xl">
        Welcome back! Glad to see you, Again!
      </Text>
      <View className="flex-col gap-9">
        <FormProvider {...formMethods}>
          <View className="flex-col gap-5">
            <FormInput
              keyboardType="email-address"
              name="email"
              placeholder="Email"
              textContentType="emailAddress"
            />
            <FormInput
              isPassword
              name="password"
              placeholder="Password"
              textContentType="password"
            />

            <View className="mt-2 flex-col gap-2">
              {serverError ? (
                <Text className="text-lg text-red-500">{serverError}</Text>
              ) : null}
              <LinkButton
                className="self-end"
                onPress={() => navigation.navigate("ForgotPassword")}
              >
                <LinkButton.Label className="text-accent text-sm">
                  Forgot password?
                </LinkButton.Label>
              </LinkButton>
            </View>
          </View>
        </FormProvider>
        <View className="flex-col gap-3">
          <Button
            isDisabled={loginMutation.isPending}
            onPress={handleSubmit(onSubmit)}
          >
            {loginMutation.isPending ? <Spinner /> : null}
            <Button.Label>Sign In</Button.Label>
          </Button>
          {biometricEnabled && biometricAvailable ? (
            <>
              <Button
                accessibilityLabel="Sign in with fingerprint or Face ID"
                isDisabled={loginMutation.isPending || biometricLoading}
                onPress={onBiometricSignIn}
                testID="biometric-sign-in-button"
                variant="outline"
              >
                {biometricLoading || loginMutation.isPending ? (
                  <Spinner />
                ) : null}
                <Button.Label>Sign in with fingerprint or Face ID</Button.Label>
              </Button>
              <Text className="text-center text-gray-500 text-sm">
                This signs in to the account saved on this phone.
              </Text>
              <LinkButton
                className="self-center"
                onPress={onRemoveBiometricSignIn}
              >
                <LinkButton.Label className="text-accent text-sm">
                  Remove saved biometric sign-in
                </LinkButton.Label>
              </LinkButton>
            </>
          ) : null}
          {biometricEnabled && !biometricAvailable ? (
            <>
              <Text className="text-center text-gray-500 text-sm">
                Biometric sign-in isn&apos;t available on this device. Use your
                email and password.
              </Text>
              <LinkButton
                className="self-center"
                onPress={onRemoveBiometricSignIn}
              >
                <LinkButton.Label className="text-accent text-sm">
                  Remove saved biometric sign-in
                </LinkButton.Label>
              </LinkButton>
            </>
          ) : null}
        </View>
      </View>
      <View className="mt-auto mb-safe-offset-1 flex-row flex-wrap justify-center">
        <Text className="text-sm">Don&apos;t have an account? </Text>
        <LinkButton onPress={() => navigation.navigate("SignUp")}>
          <LinkButton.Label className="font-bold text-primary text-sm">
            Register here
          </LinkButton.Label>
        </LinkButton>
      </View>
      <View className="mb-4 flex-row flex-wrap justify-center px-4">
        <Text className="text-center text-gray-500 text-xs">
          By signing in, you agree to our{" "}
        </Text>
        <LinkButton onPress={() => navigation.navigate("TermsOfUse")}>
          <LinkButton.Label className="text-accent text-xs underline">
            Terms of Use
          </LinkButton.Label>
        </LinkButton>
        <Text className="text-center text-gray-500 text-xs"> and </Text>
        <LinkButton onPress={() => navigation.navigate("PrivacyPolicy")}>
          <LinkButton.Label className="text-accent text-xs underline">
            Privacy Policy
          </LinkButton.Label>
        </LinkButton>
      </View>
    </Screen>
  );
}
