import { Pressable, View } from "react-native";
import { Icon } from "#/components/heroui/icon";
import { Text } from "#/components/heroui/text";
import { MinusIcon, PlusIcon } from "#/lib/icons";
import {
  formatPrice,
  type Quantities,
  type TicketTier,
  tierAvailable,
  tierQuantityLimit,
} from "./selection";

/**
 * At or below this many the count is worth showing; above it ("100000 left")
 * the number is noise and only says "plenty".
 */
const SCARCITY_THRESHOLD = 20;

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
      className={`size-12 items-center justify-center rounded-full border border-border ${
        disabled ? "opacity-40" : "active:bg-background"
      }`}
      disabled={disabled}
      onPress={onPress}
    >
      <Icon name={icon} size={18} weight="bold" />
    </Pressable>
  );
}

type Props = {
  tiers: TicketTier[];
  quantities: Quantities;
  disabled: boolean;
  onChange: (tier: TicketTier, quantity: number) => void;
};

/** Every ticket type with its own stepper, so one order can mix them. */
export function TicketSteppers({
  tiers,
  quantities,
  disabled,
  onChange,
}: Props) {
  return (
    <View className="mx-4 rounded-2xl border border-border bg-surface">
      {tiers.map((tier, index) => {
        const name = tier.name ?? "Ticket";
        const quantity = quantities[tier.id] ?? 0;
        const available = tierAvailable(tier);
        const scarce =
          available &&
          tier.available != null &&
          tier.available <= SCARCITY_THRESHOLD;

        return (
          <View
            className={`flex-row items-center gap-3 px-4 py-3 ${
              index > 0 ? "border-border border-t" : ""
            }`}
            key={tier.id}
          >
            <View className={`flex-1 gap-0.5 ${available ? "" : "opacity-60"}`}>
              <Text className="font-semibold text-base">{name}</Text>
              <Text className="text-sm tabular-nums">
                {formatPrice(tier.priceMinor)}
              </Text>
              {scarce ? (
                <Text className="text-muted text-sm">
                  {`Only ${tier.available} left`}
                </Text>
              ) : null}
            </View>
            {available ? (
              <View className="flex-row items-center gap-2">
                <StepButton
                  disabled={disabled || quantity === 0}
                  icon={MinusIcon}
                  label={`Remove one ${name}, ${quantity} selected`}
                  onPress={() => onChange(tier, quantity - 1)}
                />
                <Text
                  accessible={false}
                  className="min-w-6 text-center font-semibold text-base tabular-nums"
                  importantForAccessibility="no"
                >
                  {quantity}
                </Text>
                <StepButton
                  disabled={disabled || quantity >= tierQuantityLimit(tier)}
                  icon={PlusIcon}
                  label={`Add one ${name}, ${quantity} selected`}
                  onPress={() => onChange(tier, quantity + 1)}
                />
              </View>
            ) : (
              <Text className="text-muted text-sm">Sold out</Text>
            )}
          </View>
        );
      })}
    </View>
  );
}
