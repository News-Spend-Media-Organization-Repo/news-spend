import { Pressable, View } from "react-native";
import { Icon } from "#/components/heroui/icon";
import { Text } from "#/components/heroui/text";
import { MinusIcon, PlusIcon } from "#/lib/icons";
import { formatNaira } from "./EventRow";

/** v1 sells at most four of one tier per order. */
const MAX_PER_TYPE = 4;

/**
 * Below this many seats the count is worth showing; above it ("100000 left")
 * the number is noise and only says "plenty".
 */
const SCARCITY_THRESHOLD = 20;

export type TicketTier = {
  id: string;
  name: string | null;
  priceMinor: number;
  available: number | null;
  soldOut: boolean;
};

export type TicketChoice = {
  tierId: string;
  quantity: number;
};

export function tierQuantityLimit(tier: TicketTier) {
  return Math.min(MAX_PER_TYPE, tier.available ?? MAX_PER_TYPE);
}

export function tierAvailable(tier: TicketTier) {
  return !tier.soldOut && (tier.available == null || tier.available > 0);
}

/** "Free" reads better than "₦0" on a price or a total. */
export function formatPrice(minor: number) {
  return minor === 0 ? "Free" : formatNaira(minor);
}

function availabilityLabel(tier: TicketTier) {
  if (!tierAvailable(tier)) {
    return "Sold out";
  }
  if (tier.available != null && tier.available <= SCARCITY_THRESHOLD) {
    return `Only ${tier.available} left`;
  }
  return null;
}

type StepperProps = {
  quantity: number;
  max: number;
  onChange: (quantity: number) => void;
};

function StepButton({
  label,
  icon,
  disabled,
  onPress,
}: {
  label: string;
  icon: typeof PlusIcon;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      className={
        disabled
          ? "size-12 items-center justify-center rounded-full border border-border opacity-40"
          : "size-12 items-center justify-center rounded-full border border-border active:bg-surface"
      }
      disabled={disabled}
      onPress={onPress}
    >
      <Icon name={icon} size={18} weight="bold" />
    </Pressable>
  );
}

function QuantityStepper({ quantity, max, onChange }: StepperProps) {
  return (
    <View
      accessibilityLabel="Number of tickets"
      accessibilityValue={{ min: 1, max, now: quantity }}
      className="flex-row items-center gap-3"
    >
      <StepButton
        disabled={quantity <= 1}
        icon={MinusIcon}
        label="Fewer tickets"
        onPress={() => onChange(Math.max(1, quantity - 1))}
      />
      <Text className="min-w-6 text-center font-semibold text-base tabular-nums">
        {quantity}
      </Text>
      <StepButton
        disabled={quantity >= max}
        icon={PlusIcon}
        label="More tickets"
        onPress={() => onChange(Math.min(max, quantity + 1))}
      />
    </View>
  );
}

type Props = {
  tiers: TicketTier[];
  choice: TicketChoice | null;
  onChange: (choice: TicketChoice) => void;
};

/**
 * The tier list and its quantity stepper. Kept out of `EventDetail` so that
 * screen stays a reader of event data rather than a form.
 */
export function TicketSelection({ tiers, choice, onChange }: Props) {
  return (
    <View className="gap-2 px-4">
      {tiers.map((tier) => {
        const selected = choice?.tierId === tier.id;
        const available = tierAvailable(tier);
        const note = availabilityLabel(tier);

        return (
          <View
            className={
              selected
                ? "rounded-2xl border-2 border-p-500 px-4 py-3"
                : "rounded-2xl border border-border px-4 py-3"
            }
            key={tier.id}
          >
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled: !available }}
              className={
                available
                  ? "flex-row items-center justify-between gap-3"
                  : "flex-row items-center justify-between gap-3 opacity-50"
              }
              disabled={!available}
              onPress={() =>
                onChange({
                  tierId: tier.id,
                  // Re-tapping the chosen tier keeps its quantity.
                  quantity: selected && choice ? choice.quantity : 1,
                })
              }
            >
              <View className="flex-1 gap-0.5">
                <Text className="font-medium text-base">
                  {tier.name ?? "Ticket"}
                </Text>
                {note ? (
                  <Text className="text-muted text-sm">{note}</Text>
                ) : null}
              </View>
              <Text className="font-semibold text-base">
                {formatPrice(tier.priceMinor)}
              </Text>
            </Pressable>

            {selected && choice ? (
              <View className="mt-3 flex-row items-center justify-between border-border border-t pt-3">
                <Text className="text-muted text-sm">Quantity</Text>
                <QuantityStepper
                  max={tierQuantityLimit(tier)}
                  onChange={(quantity) =>
                    onChange({ tierId: tier.id, quantity })
                  }
                  quantity={choice.quantity}
                />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
