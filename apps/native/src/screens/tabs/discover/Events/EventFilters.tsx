import { SearchField } from "heroui-native/search-field";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "#/components/heroui/text";
import type { EventFilterState, filterChoices, When } from "./eventFilters.ts";

const WHEN_LABELS: Record<When, string> = {
  today: "Today",
  weekend: "This weekend",
  month: "This month",
};

type EventFiltersProps = {
  state: EventFilterState;
  choices: ReturnType<typeof filterChoices>;
  onChange: (state: EventFilterState) => void;
};

type Chip = {
  key: string;
  label: string;
  active: boolean;
  onPress: () => void;
};

function sameLabel(left: string | null, right: string): boolean {
  return left?.trim().toLowerCase() === right.trim().toLowerCase();
}

export function EventFilters({ state, choices, onChange }: EventFiltersProps) {
  const chips: Chip[] = [
    ...choices.when.map((when) => {
      const active = state.when === when;
      return {
        key: `when-${when}`,
        label: WHEN_LABELS[when],
        active,
        onPress: () => onChange({ ...state, when: active ? null : when }),
      };
    }),
    ...choices.cities.map((city) => {
      const active = sameLabel(state.city, city);
      return {
        key: `city-${city.toLowerCase()}`,
        label: city,
        active,
        onPress: () => onChange({ ...state, city: active ? null : city }),
      };
    }),
    ...choices.categories.map((category) => {
      const active = sameLabel(state.category, category);
      return {
        key: `category-${category.toLowerCase()}`,
        label: category,
        active,
        onPress: () =>
          onChange({ ...state, category: active ? null : category }),
      };
    }),
  ];

  return (
    <View>
      <View className="px-4 pt-2">
        <SearchField
          className="flex-1"
          onChange={(q) => onChange({ ...state, q })}
          value={state.q}
        >
          <SearchField.Group>
            <SearchField.SearchIcon
              iconProps={{ color: "#737373", size: 18 }}
            />
            <SearchField.Input
              accessibilityLabel="Search events or venues"
              autoCapitalize="none"
              autoCorrect={false}
              className="h-11 rounded-2xl border border-border bg-surface text-[16px] text-foreground"
              placeholder="Search events or venues"
            />
            <SearchField.ClearButton
              accessibilityLabel="Clear search"
              iconProps={{ color: "#737373" }}
            />
          </SearchField.Group>
        </SearchField>
      </View>

      {chips.length > 0 ? (
        // A fixed-height row, as in SearchScreen: left to size itself, the
        // horizontal ScrollView stretched the chips into tall pills on device.
        <View style={{ height: 56 }}>
          <ScrollView
            contentContainerClassName="items-center gap-2 px-4"
            horizontal
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
          >
            {chips.map((chip) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: chip.active }}
                className={
                  chip.active
                    ? "min-h-11 justify-center rounded-full bg-p-500 px-4 py-1.5"
                    : "min-h-11 justify-center rounded-full border border-border bg-surface px-4 py-1.5"
                }
                key={chip.key}
                onPress={chip.onPress}
              >
                <Text
                  className={
                    chip.active
                      ? "font-semibold text-sm text-white"
                      : "font-semibold text-muted text-sm"
                  }
                >
                  {chip.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}
