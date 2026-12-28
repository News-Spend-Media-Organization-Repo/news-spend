import { BottomSheet } from "heroui-native/bottom-sheet";
import { FieldError } from "heroui-native/field-error";
import { useBottomSheetAwareHandlers } from "heroui-native/hooks";
import { Input } from "heroui-native/input";
import { Label } from "heroui-native/label";
import { TextField } from "heroui-native/text-field";
import { type ComponentProps, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "#/components/heroui/button";
import type { Booking, BookingField } from "./useCheckout";

const MESSAGES = {
  name: "Enter both your first and last name.",
  phone: "Enter a valid phone number, like 0803 123 4567.",
} as const satisfies Record<BookingField, string>;

const SPACES = /\s+/;
const NOT_DIGITS = /\D/g;
const MIN_PHONE_DIGITS = 7;

/** Catches the plain mistakes; the server decides what is acceptable. */
function looksComplete(field: BookingField, value: string): boolean {
  return field === "name"
    ? value.trim().split(SPACES).length > 1
    : value.replace(NOT_DIGITS, "").length >= MIN_PHONE_DIGITS;
}

/** Its own component: the keyboard handlers only work inside the sheet. */
function Field({
  label,
  error,
  ...input
}: { label: string; error: string | null } & ComponentProps<typeof Input>) {
  const { onFocus, onBlur } = useBottomSheetAwareHandlers();

  return (
    <TextField isInvalid={error !== null}>
      <Label>{label}</Label>
      <Input
        accessibilityLabel={label}
        className="min-h-12 android:shadow-none"
        onBlur={onBlur}
        onFocus={onFocus}
        {...input}
      />
      {error ? <FieldError>{error}</FieldError> : null}
    </TextField>
  );
}

type Props = {
  isOpen: boolean;
  /** Only what the account is missing. */
  fields: readonly BookingField[];
  /** The detail the server would not take. */
  refused: BookingField | null;
  onClose: () => void;
  onSave: (booking: Booking) => void;
};

/**
 * What Shows needs and the account does not have. Typed values stay here while
 * the sheet is closed, so a refused one can be corrected rather than retyped.
 */
export function BookingDetailsSheet({
  isOpen,
  fields,
  refused,
  onClose,
  onSave,
}: Props) {
  const insets = useSafeAreaInsets();
  const [values, setValues] = useState({ name: "", phone: "" });
  const [incomplete, setIncomplete] = useState<readonly BookingField[]>([]);
  // The value that was turned down: editing it takes the message away.
  const [sent, setSent] = useState<Booking>({});

  const errorFor = (field: BookingField) =>
    incomplete.includes(field) ||
    (refused === field && sent[field] === values[field].trim())
      ? MESSAGES[field]
      : null;

  const change = (field: BookingField) => (value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setIncomplete((current) => current.filter((other) => other !== field));
  };

  const save = () => {
    const missing = fields.filter(
      (field) => !looksComplete(field, values[field])
    );
    setIncomplete(missing);
    if (missing.length > 0) {
      return;
    }
    const booking: Booking = {};
    for (const field of fields) {
      booking[field] = values[field].trim();
    }
    setSent(booking);
    onSave(booking);
  };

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
        <BottomSheet.Content keyboardBlurBehavior="restore">
          <View
            className="gap-4 px-4 pt-3"
            style={{ paddingBottom: insets.bottom + 8 }}
          >
            <View className="gap-1">
              <BottomSheet.Title className="font-bold text-xl">
                Who's the booking for?
              </BottomSheet.Title>
              <BottomSheet.Description>
                {`Shows needs ${fields.length > 1 ? "these" : "this"} for your tickets. We'll save ${fields.length > 1 ? "them" : "it"}, so we only ask once.`}
              </BottomSheet.Description>
            </View>
            {fields.includes("name") ? (
              <Field
                autoCapitalize="words"
                autoComplete="name"
                error={errorFor("name")}
                label="First and last name"
                maxLength={200}
                onChangeText={change("name")}
                textContentType="name"
                value={values.name}
              />
            ) : null}
            {fields.includes("phone") ? (
              <Field
                autoComplete="tel"
                error={errorFor("phone")}
                keyboardType="phone-pad"
                label="Phone number"
                maxLength={30}
                onChangeText={change("phone")}
                textContentType="telephoneNumber"
                value={values.phone}
              />
            ) : null}
            <Button className="h-auto min-h-12 py-3" onPress={save}>
              <Button.Label>Save and pay</Button.Label>
            </Button>
          </View>
        </BottomSheet.Content>
      </BottomSheet.Portal>
    </BottomSheet>
  );
}
