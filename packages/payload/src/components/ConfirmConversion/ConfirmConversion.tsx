"use client";

import {
  Button,
  TextInput,
  toast,
  useAuth,
  useDocumentInfo,
} from "@payloadcms/ui";
import type { UIFieldClientComponent } from "payload";
import { useState } from "react";
import { canSeeInternals } from "../../access/adminRoles";

/**
 * Confirm a conversion against the partner's order list and pay the user.
 *
 * Hiding the button is convenience, not security: the endpoint re-checks the
 * role, the status and the once-per-person rule.
 */
export const ConfirmConversion: UIFieldClientComponent = () => {
  const { id, savedDocumentData } = useDocumentInfo();
  const { user } = useAuth();
  const [typed, setTyped] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  if (!(id && canSeeInternals(user))) {
    return null;
  }

  const status = savedDocumentData?.status as string | undefined;
  if (status === "converted" || status === "awarded") {
    return (
      <p className="field-type field-description">
        Confirmed. {Number(savedDocumentData?.pointsAwarded ?? 0)} points
        awarded.
      </p>
    );
  }

  const submitted = savedDocumentData?.userOrderNumber as string | undefined;
  const orderNumber = typed ?? submitted ?? "";

  const confirm = async () => {
    setSending(true);
    try {
      const res = await fetch(`/api/partner-conversions/${id}/confirm`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber }),
      });
      const body = (await res.json()) as { message?: string };
      if (res.ok) {
        toast.success(body.message ?? "Confirmed.");
        window.location.reload();
        return;
      }
      toast.error(body.message ?? `Could not confirm (${res.status}).`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not reach the server."
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="field-type">
      <TextInput
        description={
          submitted
            ? "Sent by the user. Check that it is on the partner's list before confirming."
            : "The user has not sent an order number. Enter the one from the partner's list."
        }
        label="Order number"
        onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
          setTyped(event.target.value)
        }
        path="confirmOrderNumber"
        value={orderNumber}
      />
      <Button
        disabled={sending || !orderNumber.trim()}
        onClick={confirm}
        size="medium"
      >
        {sending ? "Confirming…" : "Confirm and award points"}
      </Button>
    </div>
  );
};

export default ConfirmConversion;
