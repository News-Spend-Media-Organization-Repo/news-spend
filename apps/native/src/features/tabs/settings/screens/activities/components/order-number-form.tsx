import type { PendingOffer } from "@news-spend-media/api/lib/pendingOffers";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FieldError } from "heroui-native/field-error";
import { useBottomSheetAwareHandlers } from "heroui-native/hooks";
import { Input } from "heroui-native/input";
import { Label } from "heroui-native/label";
import { TextField } from "heroui-native/text-field";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "#/components/heroui/button";
import { Text } from "#/components/heroui/text";
import { orpc } from "#/lib/orpc";

const MIN_LENGTH = 2;
const MAX_LENGTH = 64;

/**
 * Where a user tells us their order number, for a partner that cannot confirm
 * orders automatically. Must render inside the sheet: the keyboard handlers
 * only work there.
 */
export function OrderNumberForm({ offer }: { offer: PendingOffer }) {
  const { onFocus, onBlur } = useBottomSheetAwareHandlers();
  const queryClient = useQueryClient();
  const [value, setValue] = useState(offer.orderNumber ?? "");
  const [error, setError] = useState<string | null>(null);

  const submit = useMutation(
    orpc.partnerConversions.submitOrderNumber.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: orpc.activity.pendingOffers.key(),
        }),
      onError: () =>
        setError("We couldn't save your order number. Please try again."),
    })
  );

  const trimmed = value.trim();
  const isSaved = trimmed !== "" && trimmed === offer.orderNumber;

  const send = () => {
    if (trimmed.length < MIN_LENGTH) {
      setError("Enter the order number from your receipt.");
      return;
    }
    setError(null);
    submit.mutate({ contentId: offer.contentId, orderNumber: trimmed });
  };

  return (
    <View className="gap-3 rounded-xl bg-surface p-3">
      <TextField isInvalid={error !== null}>
        <Label>Order number</Label>
        <Input
          accessibilityLabel="Order number"
          autoCapitalize="characters"
          autoCorrect={false}
          className="min-h-12 android:shadow-none"
          maxLength={MAX_LENGTH}
          onBlur={onBlur}
          onChangeText={(next) => {
            setValue(next);
            setError(null);
          }}
          onFocus={onFocus}
          placeholder="From your receipt or email"
          value={value}
        />
        {error ? <FieldError>{error}</FieldError> : null}
      </TextField>
      {isSaved ? (
        <Text className="text-secondary text-sm">
          Order number sent. You can change it until it's confirmed.
        </Text>
      ) : (
        <Button
          className="h-auto min-h-12 py-3"
          isDisabled={submit.isPending}
          onPress={send}
        >
          <Button.Label>
            {submit.isPending ? "Sending…" : "Send order number"}
          </Button.Label>
        </Button>
      )}
    </View>
  );
}
