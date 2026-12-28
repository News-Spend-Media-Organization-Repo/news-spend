import { fireEvent, render, screen } from "@testing-library/react-native";

const mockTrackView = jest.fn();
const mockTrackClick = jest.fn();
let mockParams: { slug: string; id?: string };
let mockStore: { id: string; companyName: string } | undefined;

jest.mock("@react-navigation/native", () => ({
  useRoute: () => ({ params: mockParams }),
  useFocusEffect: jest.fn(),
}));
jest.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: mockStore }),
  useQueryClient: () => ({}),
  useMutation: ({ mutate }: { mutate: jest.Mock }) => ({ mutate }),
}));
jest.mock("#/lib/orpc", () => ({
  orpc: {
    store: {
      one: { queryOptions: () => ({}) },
      trackView: { mutationOptions: () => ({ mutate: mockTrackView }) },
      trackClick: { mutationOptions: () => ({ mutate: mockTrackClick }) },
    },
  },
}));
jest.mock("#/lib/partnerEventsClient", () => ({
  partnerEventsClient: { currentSessionId: () => "session-1" },
}));
jest.mock("#/state/favoriteStoreState", () => ({
  useFavoriteStores: () => ({
    toggleFavoriteStore: jest.fn(),
    isFavorite: () => false,
  }),
}));
jest.mock("#/hooks/useNavigationHeader", () => ({ useHeaderTitle: jest.fn() }));
jest.mock("#/navigation/useHeaderAction", () => ({
  useHeaderAction: jest.fn(),
}));
jest.mock("#/lib/icons", () => ({ HeartIcon: () => null }));
jest.mock("react-native-webview", () => ({
  __esModule: true,
  default: () => null,
}));
// Jest maps every heroui-native subpath to one module, so one mock covers both.
jest.mock("heroui-native/separator", () => ({
  Separator: () => null,
  Spinner: () => null,
}));
jest.mock("#/components/heroui/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("#/components/heroui/text", () => {
  const { Text } = require("react-native");
  return { Text };
});
jest.mock("#/components/heroui/button", () => {
  const { Text } = require("react-native");
  const Button = ({
    children,
    onPress,
  }: {
    children: React.ReactNode;
    onPress: () => void;
  }) => <Text onPress={onPress}>{children}</Text>;
  Button.Label = ({ children }: { children: React.ReactNode }) => (
    <Text>{children}</Text>
  );
  return { Button };
});

import ShopDetails from "../ShopDetails";

const STORE = { id: "s1", companyName: "Shopwise" };

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { slug: "shopwise", id: "s1" };
  mockStore = undefined;
});

describe("shop details tracking", () => {
  it("counts one view when the details load after the screen opens", async () => {
    const { rerender } = await render(<ShopDetails />);
    mockStore = STORE;
    await rerender(<ShopDetails />);

    expect(mockTrackView).toHaveBeenCalledTimes(1);
    expect(mockTrackView).toHaveBeenCalledWith(
      expect.objectContaining({ storeId: "s1", sessionId: "session-1" })
    );
  });

  it("waits for the details when opened from a link without an id", async () => {
    mockParams = { slug: "shopwise" };
    const { rerender } = await render(<ShopDetails />);
    expect(mockTrackView).not.toHaveBeenCalled();

    mockStore = STORE;
    await rerender(<ShopDetails />);

    expect(mockTrackView).toHaveBeenCalledTimes(1);
  });

  it("sends the session with a click", async () => {
    mockStore = STORE;
    await render(<ShopDetails />);

    await fireEvent.press(screen.getByText("Shop Now"));

    expect(mockTrackClick).toHaveBeenCalledWith(
      expect.objectContaining({ storeId: "s1", sessionId: "session-1" })
    );
  });
});
