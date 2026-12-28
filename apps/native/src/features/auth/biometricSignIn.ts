import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { storage } from "#/utils/storage";

const credentialsKey = "news-spend-biometric-credentials";
const enabledKey = "NEWS_SPEND_BIOMETRIC_SIGN_IN_ENABLED";
const cancellationPattern = /cancel(?:led|ed)/i;

function authenticationOptions(
  authenticationPrompt: string
): SecureStore.SecureStoreOptions {
  return {
    requireAuthentication: true,
    authenticationPrompt,
  };
}

export type BiometricCredentials = {
  email: string;
  password: string;
};

export type BiometricCredentialsResult =
  | { status: "ready"; credentials: BiometricCredentials }
  | {
      status:
        | "not-enabled"
        | "unavailable"
        | "cancelled"
        | "invalidated"
        | "error";
    };

export function isBiometricSignInAvailable(): boolean {
  if (Platform.OS === "web") {
    return false;
  }

  try {
    return SecureStore.canUseBiometricAuthentication();
  } catch {
    return false;
  }
}

export function hasBiometricSignIn(): boolean {
  return storage.getString(enabledKey) === "true";
}

export async function saveBiometricSignIn(
  credentials: BiometricCredentials
): Promise<boolean> {
  if (!isBiometricSignInAvailable()) {
    return false;
  }

  await SecureStore.setItemAsync(
    credentialsKey,
    JSON.stringify({
      email: credentials.email.trim(),
      password: credentials.password,
    }),
    authenticationOptions("Confirm to enable biometric sign-in")
  );
  storage.set(enabledKey, "true");
  return true;
}

export async function readBiometricSignInCredentials(): Promise<BiometricCredentialsResult> {
  if (!hasBiometricSignIn()) {
    return { status: "not-enabled" };
  }
  if (!isBiometricSignInAvailable()) {
    return { status: "unavailable" };
  }

  let serializedCredentials: string | null;
  try {
    serializedCredentials = await SecureStore.getItemAsync(
      credentialsKey,
      authenticationOptions("Sign in to NewsSpend")
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return cancellationPattern.test(message)
      ? { status: "cancelled" }
      : { status: "error" };
  }

  if (!serializedCredentials) {
    await discardInvalidCredentials();
    return { status: "invalidated" };
  }

  try {
    const parsed: unknown = JSON.parse(serializedCredentials);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("email" in parsed) ||
      !("password" in parsed) ||
      typeof parsed.email !== "string" ||
      !parsed.email.trim() ||
      typeof parsed.password !== "string" ||
      !parsed.password
    ) {
      await discardInvalidCredentials();
      return { status: "invalidated" };
    }

    return {
      status: "ready",
      credentials: {
        email: parsed.email,
        password: parsed.password,
      },
    };
  } catch {
    await discardInvalidCredentials();
    return { status: "invalidated" };
  }
}

export async function removeBiometricSignIn(): Promise<void> {
  storage.remove(enabledKey);
  await SecureStore.deleteItemAsync(credentialsKey);
}

async function discardInvalidCredentials(): Promise<void> {
  storage.remove(enabledKey);
  try {
    await SecureStore.deleteItemAsync(credentialsKey);
  } catch {
    // The invalid or outdated credential stays inaccessible without the flag.
  }
}
