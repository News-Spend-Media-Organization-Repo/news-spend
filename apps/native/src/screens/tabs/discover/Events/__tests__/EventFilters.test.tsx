import {
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react-native";

import { EventFilters } from "../EventFilters.tsx";
import { type EventFilterState, NO_FILTERS } from "../eventFilters.ts";

jest.mock("#/components/heroui/text", () => ({
  Text: require("react-native").Text,
}));

const choices = {
  when: ["today", "weekend", "month"] as const,
  cities: ["Lagos", "Abuja"],
  categories: ["Music", "Comedy"],
};

type Choices = {
  when: ("today" | "weekend" | "month")[];
  cities: string[];
  categories: string[];
};

const fullChoices: Choices = {
  when: [...choices.when],
  cities: choices.cities,
  categories: choices.categories,
};

const SOME_TEXT = /.+/;

const renderFilters = (
  state: EventFilterState = NO_FILTERS,
  onChange = jest.fn(),
  offered: Choices = fullChoices
) => <EventFilters choices={offered} onChange={onChange} state={state} />;

describe("EventFilters", () => {
  it("shows the search placeholder and clear button", async () => {
    const onChange = jest.fn();
    await render(renderFilters({ ...NO_FILTERS, q: "jazz" }, onChange));

    const input = screen.getByPlaceholderText("Search events or venues");
    expect(input.props.value).toBe("jazz");
    expect(screen.getByLabelText("Clear search")).toBeTruthy();

    await fireEvent.changeText(input, "lagos");
    expect(onChange).toHaveBeenCalledWith({ ...NO_FILTERS, q: "lagos" });

    await fireEvent.press(screen.getByLabelText("Clear search"));
    expect(onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, q: "" });
  });

  it("lists the chips in order: when, cities, then categories", async () => {
    await render(renderFilters());

    const labels = [
      "Today",
      "This weekend",
      "This month",
      "Lagos",
      "Abuja",
      "Music",
      "Comedy",
    ];
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(labels.length);
    expect(
      buttons.map(
        (button) => within(button).getByText(SOME_TEXT).props.children
      )
    ).toEqual(labels);
  });

  it("shows no chip row when there are no choices", async () => {
    await render(
      renderFilters(NO_FILTERS, jest.fn(), {
        when: [],
        cities: [],
        categories: [],
      })
    );

    expect(screen.queryByRole("button")).toBeNull();
  });

  it("toggles a when chip on and off", async () => {
    const onChange = jest.fn();
    const view = await render(renderFilters(NO_FILTERS, onChange));

    await fireEvent.press(screen.getByRole("button", { name: "This weekend" }));
    expect(onChange).toHaveBeenLastCalledWith({
      ...NO_FILTERS,
      when: "weekend",
    });

    await view.rerender(
      renderFilters({ ...NO_FILTERS, when: "weekend" }, onChange)
    );
    await fireEvent.press(screen.getByRole("button", { name: "This weekend" }));
    expect(onChange).toHaveBeenLastCalledWith(NO_FILTERS);
  });

  it("replaces the chosen city with another city", async () => {
    const onChange = jest.fn();
    await render(renderFilters({ ...NO_FILTERS, city: "Lagos" }, onChange));

    await fireEvent.press(screen.getByRole("button", { name: "Abuja" }));
    expect(onChange).toHaveBeenLastCalledWith({
      ...NO_FILTERS,
      city: "Abuja",
    });
  });

  it("marks the active chip navy and selected", async () => {
    await render(renderFilters({ ...NO_FILTERS, when: "month" }));

    const active = screen.getByRole("button", { name: "This month" });
    expect(active.props.accessibilityState).toEqual({ selected: true });
    expect(active.props.className).toContain("bg-p-500");

    const inactive = screen.getByRole("button", { name: "Today" });
    expect(inactive.props.accessibilityState).toEqual({ selected: false });
  });
});
