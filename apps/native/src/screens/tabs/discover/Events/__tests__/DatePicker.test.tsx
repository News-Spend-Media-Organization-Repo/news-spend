import { fireEvent, render, screen } from "@testing-library/react-native";
import { ScrollView } from "react-native";

import { DatePicker } from "../DatePicker";

jest.mock("#/components/heroui/text", () => ({
  Text: require("react-native").Text,
}));

const session = (id: string, startsAt: string) => ({
  id,
  eventId: "evt-1",
  startsAt,
  endsAt: null as string | null,
  currency: "NGN",
  fromPriceMinor: null,
  timezone: "Africa/Lagos",
  salesOpen: true,
  revision: "7",
});

const FRIDAY = session("fri", "2099-01-16T18:00:00.000Z");
const SATURDAY = session("sat", "2099-01-17T18:00:00.000Z");
const SUNDAY = session("sun", "2099-01-18T18:00:00.000Z");

describe("DatePicker", () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it("scrolls to the selected date when it opens off screen", async () => {
    const scrollTo = jest
      .spyOn(ScrollView.prototype, "scrollTo")
      .mockImplementation(() => {});
    await render(
      <DatePicker
        disabled={false}
        onSelect={jest.fn()}
        selectedId="sun"
        sessions={[FRIDAY, SATURDAY, SUNDAY]}
      />
    );

    const picker = screen.getByLabelText("Choose a date");
    await fireEvent(picker, "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 200, height: 80 } },
    });
    await fireEvent(
      screen.getByLabelText("Sunday 18 January, 7:00 PM"),
      "layout",
      { nativeEvent: { layout: { x: 300, y: 0, width: 120, height: 80 } } }
    );

    expect(scrollTo).toHaveBeenCalledWith({ x: 284, animated: false });
  });

  it("leaves the picker alone when the selected date is already visible", async () => {
    const scrollTo = jest
      .spyOn(ScrollView.prototype, "scrollTo")
      .mockImplementation(() => {});
    scrollTo.mockClear();
    await render(
      <DatePicker
        disabled={false}
        onSelect={jest.fn()}
        selectedId="fri"
        sessions={[FRIDAY, SATURDAY]}
      />
    );

    await fireEvent(screen.getByLabelText("Choose a date"), "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 200, height: 80 } },
    });
    await fireEvent(
      screen.getByLabelText("Friday 16 January, 7:00 PM"),
      "layout",
      { nativeEvent: { layout: { x: 0, y: 0, width: 120, height: 80 } } }
    );

    expect(scrollTo).not.toHaveBeenCalled();
  });
});
