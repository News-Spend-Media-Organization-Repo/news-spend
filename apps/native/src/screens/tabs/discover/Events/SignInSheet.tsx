import { BottomSheet } from "heroui-native/bottom-sheet";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "#/components/heroui/button";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  onSignIn: () => void;
  onCreateAccount: () => void;
};

/** Asked only at Pay: browsing and choosing need no account. */
export function SignInSheet({
  isOpen,
  onClose,
  onSignIn,
  onCreateAccount,
}: Props) {
  const insets = useSafeAreaInsets();

  return (
    <BottomSheet
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <BottomSheet.Portal disableFullWindowOverlay={__DEV__}>
        <BottomSheet.Overlay />
        <BottomSheet.Content>
          <View
            className="gap-3 px-4 pt-3"
            style={{ paddingBottom: insets.bottom + 8 }}
          >
            <BottomSheet.Title className="font-bold text-xl">
              Sign in to get your tickets
            </BottomSheet.Title>
            <BottomSheet.Description>
              Your date and tickets will still be here when you come back.
            </BottomSheet.Description>
            <Button className="h-auto min-h-12 py-3" onPress={onSignIn}>
              <Button.Label>Sign in</Button.Label>
            </Button>
            <Button
              className="h-auto min-h-12 py-3"
              onPress={onCreateAccount}
              variant="outline"
            >
              <Button.Label>Create account</Button.Label>
            </Button>
          </View>
        </BottomSheet.Content>
      </BottomSheet.Portal>
    </BottomSheet>
  );
}
