import { useNavigation, useRoute } from "@react-navigation/native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert } from "react-native";

import { toast } from "#/components/heroui/toast";
import { userQueryOptions } from "#/hooks/auth/useUser";
import { authClient } from "#/lib/authClient";
import { hydrateAuth } from "#/state/auth";
import {
  hasBiometricSignIn,
  isBiometricSignInAvailable,
  removeBiometricSignIn,
  saveBiometricSignIn,
} from "../biometricSignIn";

type LoginVariables = {
  email: string;
  password: string;
  isBiometric?: boolean;
};

type UseLoginOptions = {
  onBiometricEnabled?: () => void;
  onBiometricDisabled?: () => void;
};

function shouldOfferBiometricSignIn(variables: LoginVariables): boolean {
  return (
    !(variables.isBiometric || hasBiometricSignIn()) &&
    isBiometricSignInAvailable()
  );
}

function showBiometricEnrollmentPrompt(
  credentials: LoginVariables,
  onEnabled: (() => void) | undefined,
  onFinished: () => void
): void {
  Alert.alert(
    "Save sign-in to this phone?",
    "NewsSpend can save this login in your phone's secure storage. Your fingerprint or Face ID will protect it next time.",
    [
      {
        text: "Not now",
        style: "cancel",
        onPress: onFinished,
      },
      {
        text: "Enable",
        onPress: async () => {
          try {
            const saved = await saveBiometricSignIn(credentials);
            if (!saved) {
              toast.error("Biometric sign-in is unavailable", {
                description: "Continue using your email and password.",
              });
              return;
            }
            onEnabled?.();
            toast("Biometric sign-in enabled", {
              description: "You can use your fingerprint or Face ID next time.",
            });
          } catch {
            toast.error("Couldn't enable biometric sign-in", {
              description: "Your email and password sign-in is still active.",
            });
          } finally {
            onFinished();
          }
        },
      },
    ],
    { cancelable: false }
  );
}

async function clearRejectedBiometricSignIn(
  onDisabled: (() => void) | undefined
): Promise<void> {
  try {
    await removeBiometricSignIn();
  } catch {
    // Keep the password sign-in fallback available if cleanup fails.
  }
  onDisabled?.();
  toast.error("Biometric sign-in needs setup again", {
    description:
      "Use your email and password, then enable biometric sign-in again.",
  });
}

function useLogin(options: UseLoginOptions = {}) {
  const navigation = useNavigation();
  const route = useRoute("SignIn");
  const redirect = route.params?.redirect ?? false;
  const queryClient = useQueryClient();
  const finishSignIn = () => {
    if (redirect) {
      navigation.goBack();
    }
  };

  const login = async (data: LoginVariables) =>
    await authClient.signIn.email({
      email: data.email,
      password: data.password,
    });

  return useMutation({
    mutationFn: login,
    onSuccess: async ({ data, error }, variables) => {
      if (data) {
        toast("Sign In Successful", {
          description: "You signed in successfully",
        });

        hydrateAuth();

        queryClient.clear();
        queryClient.ensureQueryData(userQueryOptions);

        if (shouldOfferBiometricSignIn(variables)) {
          showBiometricEnrollmentPrompt(
            variables,
            options.onBiometricEnabled,
            finishSignIn
          );
          return;
        }

        finishSignIn();
        return;
      }

      if (!error) {
        return;
      }

      if (error.status === 401) {
        if (variables.isBiometric) {
          await clearRejectedBiometricSignIn(options.onBiometricDisabled);
          return;
        }
        toast.error("Wrong Credentials", {
          description: "Invalid email or password",
        });
        return;
      }

      if (error.status === 403 && error.code === "EMAIL_NOT_VERIFIED") {
        toast("Verify your email", {
          description: "Please verify your email address to continue",
        });
        navigation.navigate("Verification", {
          email: variables.email,
          otpSent: false,
        });
        return;
      }

      if (error) {
        toast.error("Something went wrong");
      }
    },
    onError: (_error) => {
      toast.error("An error occurred", {
        description: "Login failed",
      });
    },
  });
}

export default useLogin;
