import { render, screen } from "@testing-library/react-native";
import PublisherNewsSection from "./PublisherNewsSection";

jest.mock("@react-navigation/native", () => ({
  useTheme: () => ({
    colors: {
      text: "#171717",
      primary: "#a35b00",
      border: "#d4d4d8",
      card: "#ffffff",
    },
  }),
}));

it("shows source attribution and opens the original-publisher stories", async () => {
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
  expect(screen.getByText("Sahara Reporters")).toBeTruthy();
  expect(screen.getByText("Live publisher headline")).toBeTruthy();
  expect(
    screen.getByLabelText("Image for Live publisher headline")
  ).toBeTruthy();
  expect(
    screen.getByRole("button", {
      name: "Open Live publisher headline from Sahara Reporters",
    })
  ).toBeTruthy();
});
