import { render, screen } from "@testing-library/react-native";

type Result = { data?: unknown; isPending: boolean };

let mockResult: Result = { isPending: true };

jest.mock("@tanstack/react-query", () => ({
  useQuery: () => mockResult,
}));

jest.mock("#/lib/orpc", () => {
  const proc = {
    queryOptions: () => ({ queryKey: ["partnerContent", "getOne"] }),
  };
  return { orpc: { partnerContent: { getOne: proc } } };
});

jest.mock("../NewsItemAd", () => {
  const { View } = require("react-native");
  return { __esModule: true, default: () => <View testID="partner-ad" /> };
});

jest.mock("#/components/heroui/text", () => ({
  Text: require("react-native").Text,
}));

import NewsItemFallbackAd from "../NewsItemFallbackAd";

/**
 * The slot is one row in the feed, handed to the partner only after Google
 * has failed. It must not collapse in between, or the row closes and reopens
 * under the reader's thumb.
 */
describe("NewsItemFallbackAd", () => {
  it("keeps the placeholder while the partner pick is in flight", async () => {
    mockResult = { isPending: true };

    await render(<NewsItemFallbackAd slotId="slot-2" />);

    expect(screen.getByTestId("ad-placeholder")).toBeTruthy();
  });

  it("gives the slot to the partner ad", async () => {
    mockResult = { data: { title: "Partner" }, isPending: false };

    await render(<NewsItemFallbackAd slotId="slot-3" />);

    expect(screen.getByTestId("partner-ad")).toBeTruthy();
    expect(screen.queryByTestId("ad-placeholder")).toBeNull();
  });

  it("takes up no space once the query settles without an ad", async () => {
    mockResult = { isPending: false };

    const { toJSON } = await render(<NewsItemFallbackAd slotId="slot-4" />);

    expect(toJSON()).toBeNull();
  });
});
