import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react-native";
import type { PropsWithChildren } from "react";
import { Alert } from "react-native";
import useLogin from "./useLogin";

const mockEmailSignIn = jest.fn();
const mockGoBack = jest.fn();
const mockNavigate = jest.fn();
const mockHasBiometricSignIn = jest.fn();
const mockIsBiometricSignInAvailable = jest.fn();
const mockSaveBiometricSignIn = jest.fn();
const mockRemoveBiometricSignIn = jest.fn();
const mockOnBiometricEnabled = jest.fn();
const mockOnBiometricDisabled = jest.fn();

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({
    goBack: mockGoBack,
    navigate: mockNavigate,
  }),
  useRoute: () => ({ params: { redirect: true } }),
}));

jest.mock("#/lib/authClient", () => ({
  authClient: {
    signIn: {
      email: (...args: unknown[]) => mockEmailSignIn(...args),
    },
  },
}));

jest.mock("#/hooks/auth/useUser", () => ({
  userQueryOptions: {
    queryKey: ["test-user"],
    queryFn: async () => null,
  },
}));

jest.mock("#/state/auth", () => ({
  hydrateAuth: jest.fn(),
}));

jest.mock("../biometricSignIn", () => ({
  hasBiometricSignIn: () => mockHasBiometricSignIn(),
  isBiometricSignInAvailable: () => mockIsBiometricSignInAvailable(),
  removeBiometricSignIn: () => mockRemoveBiometricSignIn(),
  saveBiometricSignIn: (...args: unknown[]) => mockSaveBiometricSignIn(...args),
}));

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { gcTime: Number.POSITIVE_INFINITY, retry: false },
      mutations: { gcTime: Number.POSITIVE_INFINITY },
    },
  });
  return function Wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };
}

describe("useLogin biometric enrollment", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
    mockHasBiometricSignIn.mockReturnValue(false);
    mockIsBiometricSignInAvailable.mockReturnValue(true);
    mockEmailSignIn.mockResolvedValue({ data: { id: "reader" }, error: null });
    mockSaveBiometricSignIn.mockResolvedValue(true);
    mockRemoveBiometricSignIn.mockResolvedValue(undefined);
  });

  it("saves credentials only after the reader chooses Enable", async () => {
    const { result } = await renderHook(
      () =>
        useLogin({
          onBiometricEnabled: mockOnBiometricEnabled,
          onBiometricDisabled: mockOnBiometricDisabled,
        }),
      { wrapper: createWrapper() }
    );

    await act(async () => {
      await result.current.mutateAsync({
        email: "reader@example.com",
        password: "private-password",
      });
    });

    const buttons = jest.mocked(Alert.alert).mock.calls[0]?.[2];
    expect(mockSaveBiometricSignIn).not.toHaveBeenCalled();
    expect(buttons).toHaveLength(2);

    await act(async () => {
      await buttons?.[1]?.onPress?.();
    });

    expect(mockSaveBiometricSignIn).toHaveBeenCalledWith({
      email: "reader@example.com",
      password: "private-password",
    });
    expect(mockOnBiometricEnabled).toHaveBeenCalledTimes(1);
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it("does not save credentials when the reader declines enrollment", async () => {
    const { result } = await renderHook(
      () => useLogin({ onBiometricEnabled: mockOnBiometricEnabled }),
      { wrapper: createWrapper() }
    );

    await act(async () => {
      await result.current.mutateAsync({
        email: "reader@example.com",
        password: "private-password",
      });
    });

    const buttons = jest.mocked(Alert.alert).mock.calls[0]?.[2];
    await act(async () => {
      await buttons?.[0]?.onPress?.();
    });

    expect(mockSaveBiometricSignIn).not.toHaveBeenCalled();
    expect(mockOnBiometricEnabled).not.toHaveBeenCalled();
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it("clears an invalid saved login after a biometric sign-in is rejected", async () => {
    mockEmailSignIn.mockResolvedValue({
      data: null,
      error: { status: 401 },
    });
    const { result } = await renderHook(
      () => useLogin({ onBiometricDisabled: mockOnBiometricDisabled }),
      { wrapper: createWrapper() }
    );

    await act(async () => {
      await result.current.mutateAsync({
        email: "reader@example.com",
        password: "private-password",
        isBiometric: true,
      });
    });

    expect(mockRemoveBiometricSignIn).toHaveBeenCalledTimes(1);
    expect(mockOnBiometricDisabled).toHaveBeenCalledTimes(1);
    expect(mockGoBack).not.toHaveBeenCalled();
  });
});
