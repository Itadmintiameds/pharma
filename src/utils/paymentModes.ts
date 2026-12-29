import type { PaymentMode } from "@/types/BillingData";

export const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  CASH: "Cash",
  CARD: "Card",
  UPI: "UPI",
  CREDIT: "Credit",
};

/** Cash and credit carry no transaction reference of their own. */
export const REFERENCE_MODES: PaymentMode[] = ["UPI", "CARD"];

/** Every mode a bill was paid with, each named once: "Cash + UPI". */
export const paymentModesLabel = (modes: PaymentMode[]): string =>
  Array.from(new Set(modes))
    .map((mode) => PAYMENT_MODE_LABELS[mode] ?? mode)
    .join(" + ");
