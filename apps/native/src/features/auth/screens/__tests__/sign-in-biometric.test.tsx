import { fireEvent, render, screen } from "@testing-library/react-native";
import SignIn from "../sign-in";

const mockMutate = jest.fn();
const mockUseLogin = jest.fn();
const mockHasBiometricSignIn = jest.fn();
const mockIsBiometricSignInAvailable = jest.fn();
const mockReadBiometricSignInCredentials = jest.fn();
const mockRemoveBiometricSignIn = jest.fn();
const unavailableDeviceMessagePattern = /isn't available on this device/i;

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

  it("shows no biometric action until the reader opts in", async () => {
    await render(<SignIn />);

    expect(screen.queryByTestId("biometric-sign-in-button")).toBeNull();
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

  it("hides the biometric action when the device cannot use biometrics", async () => {
    mockHasBiometricSignIn.mockReturnValue(true);
    mockIsBiometricSignInAvailable.mockReturnValue(false);

    await render(<SignIn />);

    expect(screen.queryByTestId("biometric-sign-in-button")).toBeNull();
    expect(screen.getByText(unavailableDeviceMessagePattern)).toBeTruthy();
  });
});
