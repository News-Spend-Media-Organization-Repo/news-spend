import type { PropsWithChildren } from "react";
import { Pressable, Text } from "react-native";

type LinkButtonProps = PropsWithChildren<{
  className?: string;
  onPress?: () => void;
  testID?: string;
}>;

type LinkButtonLabelProps = PropsWithChildren<{
  className?: string;
}>;

function LinkButtonRoot({ children, onPress, testID }: LinkButtonProps) {
  return (
    <Pressable onPress={onPress} testID={testID}>
      {children}
    </Pressable>
  );
}

function Label({ children }: LinkButtonLabelProps) {
  return <Text>{children}</Text>;
}

export const LinkButton = Object.assign(LinkButtonRoot, { Label });
