import type { ReactNode } from "react";
import { Pressable } from "react-native";

type SwitchProps = {
  accessibilityLabel?: string;
  children?: ReactNode;
  isSelected?: boolean;
  onSelectedChange?: (selected: boolean) => void;
};

export const Switch = Object.assign(
  ({
    accessibilityLabel,
    children,
    isSelected = false,
    onSelectedChange,
  }: SwitchProps) => (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="switch"
      accessibilityState={{ checked: isSelected }}
      onPress={() => onSelectedChange?.(!isSelected)}
    >
      {children}
    </Pressable>
  ),
  { Thumb: () => null }
);
