import { fireEvent, render, screen } from "@testing-library/react-native";
import PublisherNewsSection from "./PublisherNewsSection";

const mockNavigate = jest.fn();

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
  useTheme: () => ({ colors: { text: "#171717" } }),
}));

jest.mock("uniwind", () => ({
  useCSSVariable: (name: string) =>
    ({
      "--color-news-frame-bg": "#fbbf24",
      "--color-news-frame-fg": "#111827",
      "--color-news-frame-muted": "#374151",
    })[name],
}));

it("shows source attribution and keeps publisher stories in NewsSpend", async () => {
  mockNavigate.mockClear();
  await render(
    <PublisherNewsSection
      stories={[
        {
          id: "publisher-live-1",
          source: "Sahara Reporters",
          title: "Live publisher headline",
          summary: "A short source-provided summary.",
          url: "https://saharareporters.com/story/1",
          publishedAt: "2026-12-28T09:00:00.000Z",
          imageUrl: "https://images.example.com/photo.jpg",
        },
      ]}
    />
  );

  expect(screen.getByText("Publisher updates")).toBeTruthy();
  expect(
    screen.getByText(
      "Live headlines from 1 publisher feed. Articles stay inside NewsSpend."
    )
  ).toBeTruthy();
  expect(screen.getByText("Sahara Reporters")).toBeTruthy();
  expect(screen.getByText("Live publisher headline")).toBeTruthy();
  expect(
    screen.getByLabelText("Image for Live publisher headline")
  ).toBeTruthy();
  const storyButton = screen.getByRole("button", {
    name: "Open Live publisher headline from Sahara Reporters",
  });
  expect(storyButton).toBeTruthy();
  fireEvent.press(storyButton);
  expect(mockNavigate).toHaveBeenCalledWith("InAppBrowser", {
    url: "https://saharareporters.com/story/1",
    title: "Live publisher headline",
    confirmOnLeave: false,
  });
});
