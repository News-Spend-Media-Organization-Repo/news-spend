import * as SecureStore from "expo-secure-store";
import { storage } from "#/utils/storage";
import {
  hasBiometricSignIn,
  isBiometricSignInAvailable,
  readBiometricSignInCredentials,
  saveBiometricSignIn,
} from "./biometricSignIn";

jest.mock("expo-secure-store", () => ({
  canUseBiometricAuthentication: jest.fn(),
  deleteItemAsync: jest.fn(),
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
}));

jest.mock("#/utils/storage", () => ({
  storage: {
    getString: jest.fn(),
    remove: jest.fn(),
    set: jest.fn(),
  },
}));

const mockCanUseBiometrics = jest.mocked(
  SecureStore.canUseBiometricAuthentication
);
const mockGetItem = jest.mocked(SecureStore.getItemAsync);
const mockGetString = jest.mocked(storage.getString);
const mockSetItem = jest.mocked(SecureStore.setItemAsync);

describe("biometric sign-in storage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCanUseBiometrics.mockReturnValue(true);
    mockGetString.mockReturnValue(undefined);
  });

  it("saves credentials only in authentication-protected secure storage", async () => {
    await expect(
      saveBiometricSignIn({
        email: " reader@example.com ",
        password: "private-password",
      })
    ).resolves.toBe(true);

    expect(mockSetItem).toHaveBeenCalledWith(
      expect.any(String),
      JSON.stringify({
        email: "reader@example.com",
        password: "private-password",
      }),
      expect.objectContaining({ requireAuthentication: true })
    );
    expect(storage.set).toHaveBeenCalledWith(expect.any(String), "true");
    expect(storage.set).not.toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("private-password")
    );
  });

  it("reads saved credentials after device authentication", async () => {
    mockGetString.mockReturnValue("true");
    mockGetItem.mockResolvedValue(
      JSON.stringify({
        email: "reader@example.com",
        password: "private-password",
      })
    );

    await expect(readBiometricSignInCredentials()).resolves.toEqual({
      status: "ready",
      credentials: {
        email: "reader@example.com",
        password: "private-password",
      },
    });
    expect(mockGetItem).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ requireAuthentication: true })
    );
  });

  it("does not read secure storage before the user enables biometrics", async () => {
    await expect(readBiometricSignInCredentials()).resolves.toEqual({
      status: "not-enabled",
    });
    expect(mockGetItem).not.toHaveBeenCalled();
  });

  it("keeps saved credentials when the user cancels the biometric prompt", async () => {
    mockGetString.mockReturnValue("true");
    mockGetItem.mockRejectedValue(new Error("User canceled the operation."));

    await expect(readBiometricSignInCredentials()).resolves.toEqual({
      status: "cancelled",
    });
    expect(storage.remove).not.toHaveBeenCalled();
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
  });

  it("clears the enabled state when the biometric credential is invalidated", async () => {
    mockGetString.mockReturnValue("true");
    mockGetItem.mockResolvedValue(null);

    await expect(readBiometricSignInCredentials()).resolves.toEqual({
      status: "invalidated",
    });
    expect(storage.remove).toHaveBeenCalledWith(expect.any(String));
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(
      expect.any(String)
    );
  });

  it("falls back when the device has no available biometric method", async () => {
    mockCanUseBiometrics.mockReturnValue(false);
    mockGetString.mockReturnValue("true");

    expect(isBiometricSignInAvailable()).toBe(false);
    expect(hasBiometricSignIn()).toBe(true);
    await expect(readBiometricSignInCredentials()).resolves.toEqual({
      status: "unavailable",
    });
    expect(mockGetItem).not.toHaveBeenCalled();
  });
});
