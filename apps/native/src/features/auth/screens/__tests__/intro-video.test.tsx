import { fireEvent, render, screen } from "@testing-library/react-native";
import IntroVideo from "../intro-video";

const mockReplace = jest.fn();
let mockStatus = "readyToPlay";
let mockEnd: (() => void) | undefined;
const mockPlayer = { pause: jest.fn(), play: jest.fn(), muted: false };

jest.mock("@react-navigation/native", () => ({
  useIsFocused: () => true,
  useNavigation: () => ({ replace: mockReplace }),
}));
jest.mock("#/hooks/useMarkInteractive", () => ({
  useMarkInteractive: jest.fn(),
}));
jest.mock("expo", () => ({
  ...jest.requireActual("expo"),
  useEvent: () => ({ status: mockStatus }),
  useEventListener: (_: unknown, __: string, listener: () => void) => {
    mockEnd = listener;
  },
}));
jest.mock("expo-video", () => ({
  useVideoPlayer: () => mockPlayer,
  VideoView: () => null,
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockStatus = "readyToPlay";
});

it("moves on to onboarding once, on skip or when the video ends", async () => {
  await render(<IntroVideo />);
  await fireEvent.press(screen.getByLabelText("Skip welcome video"));
  mockEnd?.();
  expect(mockReplace).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledWith("Onboarding");
});

it("does not trap the reader when the video cannot play", async () => {
  mockStatus = "error";
  await render(<IntroVideo />);
  expect(mockReplace).toHaveBeenCalledWith("Onboarding");
});

it("lets the reader turn the sound off", async () => {
  await render(<IntroVideo />);
  await fireEvent.press(screen.getByLabelText("Turn sound off"));
  expect(mockPlayer.muted).toBe(true);
});
