import { fireEvent, render, screen } from "@testing-library/react-native";

import { EventRow, type EventRowEvent } from "../EventRow";

jest.mock("#/components/heroui/text", () => ({
  Text: require("react-native").Text,
}));
jest.mock("#/components/heroui/image", () => ({
  Image: (props: Record<string, unknown>) => {
    const { View } = require("react-native");
    return <View {...props} testID="event-image" />;
  },
}));
jest.mock("#/components/heroui/icon", () => ({
  Icon: () => {
    const { View } = require("react-native");
    return <View testID="event-icon" />;
  },
}));

const event = (overrides: Partial<EventRowEvent> = {}): EventRowEvent => ({
  id: "evt-1",
  title: "Lagos Live",
  description: "A show",
  venue: "Sample Hall",
  city: "Lagos",
  category: "Music",
  imageUrl: "https://img.test/1.jpg",
  startsAt: "2027-01-15T18:00:00.000Z",
  endsAt: "2027-01-15T21:00:00.000Z",
  currency: "NGN",
  fromPriceMinor: 500_000,
  free: false,
  onSale: true,
  pointsFrom: 150,
  ...overrides,
});

const VENUE = "Sample Hall";
const DATE = "Fri 15 Jan, 7:00 PM";
const VENUE_DATE = `${VENUE} · ${DATE}`;
const FROM_PRICE = /From ₦/;
const ANY_DOT = /·/;

describe("EventRow", () => {
  // The fixtures are dated 15 Jan 2027 and the card compares endsAt with the
  // real clock, so without pinning it every test breaks once that date passes.
  beforeEach(() => {
    jest
      .spyOn(Date, "now")
      .mockReturnValue(new Date("2027-01-14T12:00:00.000Z").getTime());
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("renders the title, venue with date, and from-price", async () => {
    await render(<EventRow event={event()} onPress={jest.fn()} />);

    expect(screen.getByText("Lagos Live")).toBeTruthy();
    expect(screen.getByText(VENUE_DATE)).toBeTruthy();
    expect(screen.getByText("From ₦5,000")).toBeTruthy();
  });

  it("shows Earn Dream Points when the event earns points", async () => {
    await render(
      <EventRow event={event({ pointsFrom: 250 })} onPress={jest.fn()} />
    );

    expect(screen.getByText("Earn Dream Points")).toBeTruthy();
    expect(screen.queryByText("250 points")).toBeNull();
    expect(screen.queryByTestId("event-points-pill")).toBeNull();
  });

  it("hides Earn Dream Points when the event earns none", async () => {
    await render(
      <EventRow event={event({ pointsFrom: 0 })} onPress={jest.fn()} />
    );

    expect(screen.queryByText("Earn Dream Points")).toBeNull();
  });

  it("shows Free for a free event", async () => {
    await render(
      <EventRow
        event={event({ free: true, fromPriceMinor: null, pointsFrom: 0 })}
        onPress={jest.fn()}
      />
    );

    expect(screen.getByText("Free")).toBeTruthy();
    expect(screen.queryByText(FROM_PRICE)).toBeNull();
  });

  it("shows Ended instead of a from-price once sales stop", async () => {
    await render(
      <EventRow
        event={event({ onSale: false, pointsFrom: 0 })}
        onPress={jest.fn()}
      />
    );

    expect(screen.getByText("Ended")).toBeTruthy();
    expect(screen.queryByText(FROM_PRICE)).toBeNull();
  });

  it("shows Ended when the event already finished", async () => {
    await render(
      <EventRow
        event={event({ endsAt: "2020-01-01T22:00:00.000Z", pointsFrom: 0 })}
        onPress={jest.fn()}
      />
    );

    expect(screen.getByText("Ended")).toBeTruthy();
  });

  it("shows a multi-day date span", async () => {
    await render(
      <EventRow
        event={event({ endsAt: "2027-01-17T12:00:00.000Z" })}
        onPress={jest.fn()}
      />
    );

    expect(screen.getByText(`${VENUE} · Fri 15 to Sun 17 Jan`)).toBeTruthy();
  });

  it("does not throw on a malformed start date and leaves no stray dot", async () => {
    await render(
      <EventRow event={event({ startsAt: "not-a-date" })} onPress={jest.fn()} />
    );

    expect(screen.getByText("Lagos Live")).toBeTruthy();
    expect(screen.getByText(VENUE)).toBeTruthy();
    expect(screen.queryByText(ANY_DOT)).toBeNull();
  });

  it("shows the navy date panel when there is no image", async () => {
    await render(
      <EventRow event={event({ imageUrl: null })} onPress={jest.fn()} />
    );

    expect(
      screen.getByText("15 Jan", { includeHiddenElements: true })
    ).toBeTruthy();
    expect(screen.queryByTestId("event-image")).toBeNull();
  });

  it("leaves no stray dot or price when venue or price is missing", async () => {
    await render(
      <EventRow
        event={event({ venue: null, fromPriceMinor: null, pointsFrom: 0 })}
        onPress={jest.fn()}
      />
    );

    expect(screen.getByText(DATE)).toBeTruthy();
    expect(screen.queryByText(ANY_DOT)).toBeNull();
    expect(screen.queryByText(FROM_PRICE)).toBeNull();
  });

  it("is one button with a spoken label for the whole card", async () => {
    const onPress = jest.fn();
    await render(<EventRow event={event()} onPress={onPress} />);

    const button = screen.getByRole("button", {
      name: "Lagos Live, Sample Hall, Fri 15 Jan, 7:00 PM, From ₦5,000, Earn Dream Points",
    });
    expect(screen.getByText("Lagos Live").props.accessible).toBe(false);

    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalled();
  });

  it("keeps the same details, without the tear line, when compact", async () => {
    const onPress = jest.fn();
    await render(<EventRow compact event={event()} onPress={onPress} />);

    expect(screen.getByText("Lagos Live")).toBeTruthy();
    expect(screen.getByText(VENUE_DATE)).toBeTruthy();
    expect(screen.getByText("From ₦5,000")).toBeTruthy();
    expect(screen.getByText("Earn Dream Points")).toBeTruthy();
    expect(
      screen.getByTestId("event-image", { includeHiddenElements: true })
    ).toBeTruthy();
    expect(screen.getByTestId("event-row-compact")).toBeTruthy();

    await fireEvent.press(
      screen.getByRole("button", {
        name: "Lagos Live, Sample Hall, Fri 15 Jan, 7:00 PM, From ₦5,000, Earn Dream Points",
      })
    );
    expect(onPress).toHaveBeenCalled();
  });

  it("shows the date in place of a missing picture when compact", async () => {
    await render(
      <EventRow compact event={event({ imageUrl: null })} onPress={jest.fn()} />
    );

    expect(
      screen.getByText("15 Jan", { includeHiddenElements: true })
    ).toBeTruthy();
    expect(screen.queryByTestId("event-image")).toBeNull();
  });
});
