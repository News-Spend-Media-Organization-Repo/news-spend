import { fireEvent, render, screen } from "@testing-library/react-native";

const mockHandleClick = jest.fn();
const mockNavigate = jest.fn();
const mockTrackDiscover = jest.fn();
const LAGOS_JAZZ_LABEL = /Lagos Jazz Night/;

jest.mock("#/hooks/usePartnerClick", () => ({
  usePartnerClick: () => ({ handleClick: mockHandleClick }),
}));
jest.mock("#/lib/discoverAnalyticsClient", () => ({
  trackDiscover: (...args: unknown[]) => mockTrackDiscover(...args),
}));
jest.mock("#/utils/getImageData", () => ({
  getImageData: () => ({ url: "https://img/x.png", blurhash: undefined }),
}));
jest.mock("../../SizedImage", () => ({ SizedImage: () => null }));
jest.mock("../../heroui/image", () => ({ Image: () => null }));
jest.mock("react-native-gesture-handler", () => ({
  ScrollView: require("react-native").ScrollView,
}));
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));

import BooksSection from "../BooksSection";
import { booksSeenOnArrival } from "../booksRow";
import EventsSection from "../EventsSection";

beforeEach(() => jest.clearAllMocks());

const event = {
  id: "e1",
  title: "Lagos Jazz Night",
  venue: "Terra Kulture",
  city: "Lagos",
  startsAt: "2099-03-07T18:00:00.000Z",
  endsAt: null,
  fromPriceMinor: 500_000,
  free: false,
  pointsFrom: 20,
} as never;

describe("BooksSection", () => {
  const book = { id: "b1", title: "Things Fall Apart" } as never;

  it("reports a tap under the placement the books are booked on", async () => {
    await render(<BooksSection books={[book]} />);
    await fireEvent.press(screen.getByLabelText("Things Fall Apart"));

    expect(mockHandleClick).toHaveBeenCalledWith(
      book,
      "homepage-trending-books"
    );
  });

  it("opens Discover on books from See all", async () => {
    await render(<BooksSection books={[book]} />);
    await fireEvent.press(screen.getByLabelText("See all books"));

    expect(mockNavigate).toHaveBeenCalledWith("Discover", {
      screen: "DiscoverHome",
      params: { section: "books" },
    });
  });
});

describe("EventsSection", () => {
  it("opens the event and records it as opened from Home", async () => {
    await render(<EventsSection events={[event]} />);
    await fireEvent.press(screen.getByLabelText(LAGOS_JAZZ_LABEL));

    expect(mockNavigate).toHaveBeenCalledWith("EventDetail", { id: "e1" });
    expect(mockTrackDiscover).toHaveBeenCalledWith({
      event: "open",
      itemType: "event",
      itemId: "e1",
      section: "home",
    });
  });

  it("opens Discover on events from See all", async () => {
    await render(<EventsSection events={[event]} />);
    await fireEvent.press(screen.getByLabelText("See all upcoming events"));

    expect(mockNavigate).toHaveBeenCalledWith("Discover", {
      screen: "DiscoverHome",
      params: { section: "events" },
    });
  });

  it("shows a real empty state when no upcoming events are available", async () => {
    await render(<EventsSection events={[]} />);

    expect(
      screen.getByText("No upcoming events are available right now.")
    ).toBeTruthy();
    expect(screen.getByLabelText("See all upcoming events")).toBeTruthy();
  });
});

describe("booksSeenOnArrival", () => {
  const books = ["a", "b", "c", "d", "e"];

  it.each([
    [320, 2],
    [390, 3],
    [50, 1],
  ])("on a %ipt-wide screen counts %i whole covers", (width, count) => {
    expect(booksSeenOnArrival(books, width)).toHaveLength(count);
  });
});
