import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { OrderNumberForm } from "../components/order-number-form";

const mockSubmit = jest.fn();

jest.mock("heroui-native/hooks", () => ({
  useBottomSheetAwareHandlers: () => ({}),
}));
jest.mock("#/components/heroui/button", () => {
  const { Pressable, Text } = jest.requireActual("react-native");
  const Button = ({
    children,
    onPress,
  }: {
    children: React.ReactNode;
    onPress: () => void;
  }) => <Pressable onPress={onPress}>{children}</Pressable>;
  Button.Label = ({ children }: { children: React.ReactNode }) => (
    <Text>{children}</Text>
  );
  return { Button };
});
jest.mock("#/components/heroui/text", () => ({
  Text: jest.requireActual("react-native").Text,
}));
jest.mock("#/lib/orpc", () => ({
  orpc: {
    partnerConversions: {
      submitOrderNumber: {
        mutationOptions: (options: object) => ({
          mutationFn: (input: unknown) => mockSubmit(input),
          ...options,
        }),
      },
    },
    activity: { pendingOffers: { key: () => ["pendingOffers"] } },
  },
}));

const offer = {
  contentId: "c1",
  title: "Buy a book",
  partnerName: "Acme",
  state: "pending" as const,
  expectedWithinDays: 7,
  points: 50,
  clickedAt: "2026-12-18T10:00:00.000Z",
  orderNumber: null as string | null,
  takesOrderNumber: true,
};

const show = (overrides: Partial<typeof offer> = {}) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { mutations: { retry: false, gcTime: 0 } },
        })
      }
    >
      <OrderNumberForm offer={{ ...offer, ...overrides }} />
    </QueryClientProvider>
  );

describe("OrderNumberForm", () => {
  beforeEach(() => mockSubmit.mockReset());

  it("sends the trimmed order number for this offer", async () => {
    mockSubmit.mockResolvedValue({ success: true });
    await show();
    await fireEvent.changeText(
      screen.getByLabelText("Order number"),
      " A-100 "
    );
    await fireEvent.press(screen.getByText("Send order number"));
    await waitFor(() =>
      expect(mockSubmit).toHaveBeenCalledWith({
        contentId: "c1",
        orderNumber: "A-100",
      })
    );
  });

  it("asks for a number instead of sending a blank one", async () => {
    await show();
    await fireEvent.press(screen.getByText("Send order number"));
    expect(
      screen.getByText("Enter the order number from your receipt.")
    ).toBeTruthy();
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("says so when the number could not be saved", async () => {
    mockSubmit.mockRejectedValue(new Error("offline"));
    await show();
    await fireEvent.changeText(screen.getByLabelText("Order number"), "A-100");
    await fireEvent.press(screen.getByText("Send order number"));
    expect(
      await screen.findByText(
        "We couldn't save your order number. Please try again."
      )
    ).toBeTruthy();
  });

  it("shows a sent number as sent until it is edited", async () => {
    await show({ orderNumber: "A-100" });
    expect(screen.queryByText("Send order number")).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Order number"), "A-101");
    expect(screen.getByText("Send order number")).toBeTruthy();
  });
});
