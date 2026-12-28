const mockDispatch = jest.fn();
const mockNavigate = jest.fn();

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ dispatch: mockDispatch, navigate: mockNavigate }),
}));
jest.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: 0,
    isLoading: false,
    isRefetching: false,
    refetch: jest.fn(),
  }),
}));
jest.mock("expo-application", () => ({
  nativeApplicationVersion: "2.7.3",
  nativeBuildVersion: "1",
}));
jest.mock("heroui-native/pressable-feedback", () => {
  const { Pressable, View } = require("react-native");
  const PressableFeedback = ({
    children,
    onPress,
  }: {
    children: React.ReactNode;
    onPress?: () => void;
  }) => (
    <Pressable accessibilityRole="button" onPress={onPress}>
      {children}
    </Pressable>
  );
  PressableFeedback.Scale = ({ children }: { children: React.ReactNode }) => (
    <View>{children}</View>
  );
  PressableFeedback.Ripple = () => null;
  return { PressableFeedback };
});
jest.mock("heroui-native", () => {
  const { Text, View } = require("react-native");
  const pass = ({ children }: { children: React.ReactNode }) => (
    <View>{children}</View>
  );
  const Avatar = Object.assign(
    ({ children }: { children: React.ReactNode }) => <View>{children}</View>,
    {
      Image: () => null,
      Fallback: ({ children }: { children: React.ReactNode }) => (
        <Text>{children}</Text>
      ),
    }
  );
  const Card = Object.assign(
    ({ children }: { children: React.ReactNode }) => <View>{children}</View>,
    {
      Header: pass,
      Body: pass,
      Footer: pass,
    }
  );
  const ListGroup = Object.assign(
    ({ children }: { children: React.ReactNode }) => <View>{children}</View>,
    {
      Item: pass,
      ItemPrefix: pass,
      ItemContent: pass,
      ItemDescription: ({ children }: { children: React.ReactNode }) => (
        <Text>{children}</Text>
      ),
      ItemTitle: ({ children }: { children: React.ReactNode }) => (
        <Text>{children}</Text>
      ),
      ItemSuffix: pass,
    }
  );
  return {
    Avatar,
    Card,
    cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
    ListGroup,
    Separator: () => null,
    Spinner: () => null,
    useTextComponent: () => ({ textProps: {} }),
    useThemeColor: () => "#000000",
  };
});
jest.mock("#/components/heroui/button", () => {
  const { Pressable, Text } = require("react-native");
  const Button = ({
    children,
    onPress,
  }: {
    children: React.ReactNode;
    onPress?: () => void;
  }) => (
    <Pressable accessibilityRole="button" onPress={onPress}>
      {children}
    </Pressable>
  );
  Button.Label = ({ children }: { children: React.ReactNode }) => (
    <Text>{children}</Text>
  );
  return { Button };
});
jest.mock("#/components/heroui/icon", () => ({ Icon: () => null }));
jest.mock("#/components/heroui/progress", () => ({
  ProgressBar: () => null,
}));
jest.mock("#/components/heroui/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("#/components/heroui/text", () => ({
  Text: require("react-native").Text,
}));
jest.mock("#/hooks/useMarkInteractive", () => ({
  useMarkInteractive: jest.fn(),
}));
jest.mock("#/lib/icons", () => {
  const icon = () => null;
  return {
    ArrowClockwiseIcon: icon,
    ArticleIcon: icon,
    BellRingingIcon: icon,
    ChartLineIcon: icon,
    HardDrivesIcon: icon,
    IdentificationBadgeIcon: icon,
    LockKeyIcon: icon,
    MonitorIcon: icon,
    PhoneCallIcon: icon,
    ShareIcon: icon,
    StarIcon: icon,
    TicketIcon: icon,
    TrashIcon: icon,
    UserIcon: icon,
    UserMinusIcon: icon,
  };
});
jest.mock("#/lib/orpc", () => ({
  orpc: {
    activity: { totalPoints: { queryOptions: () => ({}) } },
  },
}));
jest.mock("#/state/auth", () => ({
  authState: {
    user: {
      id: "user-a",
      isAnonymous: false,
      name: "Ada Sample",
      user_id: "u1",
      username: "ada",
    },
  },
  logout: jest.fn(),
}));
jest.mock("#/state/appearance", () => ({
  appearanceState: { darkMode: false },
  setDarkMode: jest.fn(),
}));
jest.mock("valtio", () => ({
  useSnapshot: (state: unknown) => state,
}));
jest.mock("#/state/route-state", () => ({ useTabBarHeight: () => 83 }));
jest.mock("#/utils/featureFlags", () => ({ FOR_YOU_ENABLED: false }));
let mockEventsEnabled = true;
jest.mock("#/state/feature-flags", () => ({
  useEventsEnabled: () => mockEventsEnabled,
}));
jest.mock("#/utils/index", () => ({ avatarColor: () => "#000" }));
jest.mock("#/features/tabs/settings/screens/rate-app/RateAppSheet", () => ({
  RateAppSheet: () => null,
}));

import { fireEvent, render, screen } from "@testing-library/react-native";
import SettingsHome from "../SettingsHome";

describe("SettingsHome", () => {
  beforeEach(() => {
    mockEventsEnabled = true;
  });

  it("has no My event tickets row while events are off", async () => {
    mockEventsEnabled = false;
    await render(<SettingsHome />);

    expect(screen.getByRole("button", { name: "Activities" })).toBeTruthy();
    expect(screen.queryByText("My event tickets")).toBeNull();
  });

  it("opens My tickets through the Discover stack", async () => {
    await render(<SettingsHome />);
    await fireEvent.press(
      screen.getByRole("button", { name: "My event tickets" })
    );

    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "POP_TO",
        payload: expect.objectContaining({
          name: "Tab",
          params: {
            screen: "Discover",
            params: { screen: "MyTickets", initial: false, pop: true },
          },
        }),
      })
    );
  });

  it("lets readers turn on dark mode", async () => {
    await render(<SettingsHome />);

    const darkModeSwitch = screen.getByRole("switch", { name: "Dark mode" });
    expect(darkModeSwitch.props.accessibilityState.checked).toBe(false);

    await fireEvent.press(darkModeSwitch);

    expect(
      jest.requireMock("#/state/appearance").setDarkMode
    ).toHaveBeenCalledWith(true);
  });
});
