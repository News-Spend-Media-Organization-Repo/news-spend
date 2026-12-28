import { fireEvent, render, screen } from "@testing-library/react-native";
import SignIn from "../sign-in";

const mockMutate = jest.fn();
const mockUseLogin = jest.fn();
const mockHasBiometricSignIn = jest.fn();
const mockIsBiometricSignInAvailable = jest.fn();
const mockReadBiometricSignInCredentials = jest.fn();
const mockRemoveBiometricSignIn = jest.fn();
const unavailableMessagePattern = /available on supported mobile devices/i;

jest.mock("@react-navigation/native", () => ({
  useIsFocused: () => true,
  useNavigation: () => ({
    navigate: jest.fn(),
  }),
}));

jest.mock("../../hooks/useLogin", () => ({
  __esModule: true,
  default: () => mockUseLogin(),
}));

jest.mock("../../biometricSignIn", () => ({
  hasBiometricSignIn: () => mockHasBiometricSignIn(),
  isBiometricSignInAvailable: () => mockIsBiometricSignInAvailable(),
  readBiometricSignInCredentials: (...args: unknown[]) =>
    mockReadBiometricSignInCredentials(...args),
  removeBiometricSignIn: (...args: unknown[]) =>
    mockRemoveBiometricSignIn(...args),
}));

describe("SignIn biometric action", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseLogin.mockReturnValue({ mutate: mockMutate, isPending: false });
    mockHasBiometricSignIn.mockReturnValue(false);
    mockIsBiometricSignInAvailable.mockReturnValue(true);
    mockRemoveBiometricSignIn.mockResolvedValue(undefined);
  });

  it("shows the setup action before the reader opts in", async () => {
    await render(<SignIn />);

    expect(screen.getByTestId("biometric-sign-in-button")).toBeTruthy();
    expect(screen.getByText("Set up fingerprint or Face ID")).toBeTruthy();
  });

  it("starts setup with the entered email and password", async () => {
    await render(<SignIn />);
    await fireEvent.press(screen.getByTestId("biometric-sign-in-button"));

    expect(mockMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        email: expect.any(String),
        password: expect.any(String),
      }),
      {}
    );
  });

  it("uses the protected saved credentials when the reader taps the biometric action", async () => {
    mockHasBiometricSignIn.mockReturnValue(true);
    mockReadBiometricSignInCredentials.mockResolvedValue({
      status: "ready",
      credentials: {
        email: "reader@example.com",
        password: "private-password",
      },
    });

    await render(<SignIn />);
    await fireEvent.press(screen.getByTestId("biometric-sign-in-button"));

    expect(mockMutate).toHaveBeenCalledWith({
      email: "reader@example.com",
      password: "private-password",
      isBiometric: true,
    });
  });

  it("shows an unavailable biometric action when the device cannot use it", async () => {
    mockHasBiometricSignIn.mockReturnValue(true);
    mockIsBiometricSignInAvailable.mockReturnValue(false);

    await render(<SignIn />);

    expect(screen.getByTestId("biometric-sign-in-button")).toBeTruthy();
    expect(
      screen.getByText("Sign in with fingerprint or Face ID")
    ).toBeTruthy();
    expect(screen.getByText(unavailableMessagePattern)).toBeTruthy();
  });
});
