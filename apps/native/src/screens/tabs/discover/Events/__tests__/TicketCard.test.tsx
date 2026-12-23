import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Pressable, StyleSheet, Text } from "react-native";
import { TicketCard } from "../TicketCard";

const mockTiming = jest.fn((value: number, _config?: unknown) => value);
let mockReducedMotion = false;

jest.mock("react-native-reanimated", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: { View },
    // Unlike the shared mock, writing a value draws again, so a test can see
    // where an animation ends up.
    useSharedValue: (initial: number) => {
      const [current, setCurrent] = React.useState(initial);
      return React.useMemo(
        () => ({
          get value() {
            return current;
          },
          set value(next: number) {
            setCurrent(next);
          },
        }),
        [current]
      );
    },
    useAnimatedStyle: (style: () => unknown) => style(),
    useReducedMotion: () => mockReducedMotion,
    withTiming: (value: number, config?: unknown) => mockTiming(value, config),
  };
});

jest.mock("#/components/heroui/text", () => ({
  Text: require("react-native").Text,
}));
jest.mock("#/components/heroui/icon", () => ({
  Icon: () => {
    const { View } = require("react-native");
    return <View testID="ticket-icon" />;
  },
}));
jest.mock("#/components/heroui/image", () => ({
  Image: (props: Record<string, unknown>) => {
    const { View } = require("react-native");
    return <View {...props} testID="ticket-image" />;
  },
}));

const LONG_NAME =
  "The Very Long Lagos International Festival of Music, Comedy and Food 2027";

const card = (
  props: Partial<Omit<React.ComponentProps<typeof TicketCard>, "muted">> & {
    muted?: boolean;
  } = {}
) => (
  <TicketCard
    date="Fri 15 Jan, 7:00 PM"
    day="15 Jan"
    tickets="2 × Regular"
    title="Lagos Live"
    venue="Eko Centre"
    {...props}
  >
    {props.children ?? <Text>Not paid yet</Text>}
  </TicketCard>
);

const greyness = () =>
  StyleSheet.flatten(
    screen.getByTestId("ticket-artwork-muted", { includeHiddenElements: true })
      .props.style
  ).opacity;

describe("TicketCard", () => {
  beforeEach(() => {
    mockReducedMotion = false;
    mockTiming.mockClear();
  });

  it("shows the event, the date, the tickets and the stub", async () => {
    await render(card());

    for (const text of [
      "Lagos Live",
      "Eko Centre",
      "Fri 15 Jan, 7:00 PM",
      "2 × Regular",
      "Not paid yet",
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
  });

  it("reads the ticket as one sentence and leaves the stub reachable", async () => {
    const onPress = jest.fn();
    await render(
      card({
        children: (
          <Pressable accessibilityRole="button" onPress={onPress}>
            <Text>View receipt</Text>
          </Pressable>
        ),
      })
    );

    const face = screen.getByLabelText(
      "Lagos Live, Eko Centre, Fri 15 Jan, 7:00 PM, 2 × Regular"
    );
    expect(face.props.accessible).toBe(true);

    await fireEvent.press(screen.getByRole("button"));
    expect(onPress).toHaveBeenCalled();
  });

  it("leaves out what an older order does not have", async () => {
    await render(
      card({ date: null, day: null, tickets: "2 × Ticket", venue: null })
    );

    expect(screen.queryByText("Date")).toBeNull();
    expect(screen.getByLabelText("Lagos Live, 2 × Ticket")).toBeTruthy();
    expect(
      screen.getByTestId("ticket-icon", { includeHiddenElements: true })
    ).toBeTruthy();
  });

  it("never cuts a long event name", async () => {
    await render(card({ title: LONG_NAME }));

    expect(screen.getByText(LONG_NAME).props.numberOfLines).toBeUndefined();
  });

  it("shows the event image when there is one", async () => {
    await render(card({ imageUrl: "https://img.test/1.jpg" }));

    expect(
      screen.getByTestId("ticket-image", { includeHiddenElements: true }).props
        .source
    ).toEqual({ uri: "https://img.test/1.jpg" });
    expect(
      screen.queryByText("15 Jan", { includeHiddenElements: true })
    ).toBeNull();
  });

  it("shows the day and month without an image, or when it will not load", async () => {
    const view = await render(card());
    expect(
      screen.getByText("15 Jan", { includeHiddenElements: true })
    ).toBeTruthy();

    await view.rerender(card({ imageUrl: "https://img.test/gone.jpg" }));
    await act(() => {
      screen
        .getByTestId("ticket-image", { includeHiddenElements: true })
        .props.onError();
    });
    expect(
      screen.getByText("15 Jan", { includeHiddenElements: true })
    ).toBeTruthy();
  });

  it("can leave the artwork out", async () => {
    await render(card({ artwork: false }));

    expect(
      screen.queryByText("15 Jan", { includeHiddenElements: true })
    ).toBeNull();
    expect(screen.getByText("Lagos Live")).toBeTruthy();
  });

  it("is grey from the first frame when muted, with nothing to watch", async () => {
    await render(card({ muted: true }));

    expect(greyness()).toBeGreaterThan(0);
    expect(mockTiming).not.toHaveBeenCalled();
  });

  it("fades back to colour when it stops being muted", async () => {
    const view = await render(card({ muted: true }));
    await view.rerender(card({ muted: false }));

    expect(mockTiming).toHaveBeenCalledWith(0, expect.anything());
    expect(greyness()).toBe(0);
  });

  it("returns to colour at once when reduced motion is on", async () => {
    mockReducedMotion = true;
    const view = await render(card({ muted: true }));
    await view.rerender(card({ muted: false }));

    expect(mockTiming).not.toHaveBeenCalled();
    expect(greyness()).toBe(0);
  });
});
