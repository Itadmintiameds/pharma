"use client";

/**
 * The payments taken for a new bill, or towards the balance of a saved one. One
 * is enough for most; "Add New Payment" takes what is left through another
 * mode. An in-patient may also leave a balance pending, or put a whole new bill
 * on credit.
 */

import React from "react";
import { Plus, Trash2 } from "lucide-react";
import Input from "@/app/components/common/Input";
import type { PaymentMode } from "@/types/BillingData";
import {
  TRANSACTION_ID_MAX,
  sanitizeNumber,
  sanitizeTransactionId,
  type SplitPaymentErrors,
  type SplitPaymentInput,
} from "@/app/schema/BillingSchema";
import { formatAmount } from "@/utils/billingTotals";
import { REFERENCE_MODES } from "@/utils/paymentModes";
import PaymentModePicker from "./PaymentModePicker";

const COLLECTING_MODES: PaymentMode[] = ["CASH", "UPI", "CARD"];

export interface PaymentRow extends SplitPaymentInput {
  id: number;
}

interface SplitPaymentFieldsProps {
  rows: PaymentRow[];
  amountDue: number;
  /** Still to be collected; negative when the rows come to more than the bill. */
  remaining: number;
  errors: SplitPaymentErrors;
  /** In-patients: what is not collected stays pending. */
  canPayPartially: boolean;
  canPayOnCredit: boolean;
  /** What `amountDue` is called under the first amount. */
  amountDueLabel: string;
  onChange: (rows: PaymentRow[]) => void;
}

const SplitPaymentFields: React.FC<SplitPaymentFieldsProps> = ({
  rows,
  amountDue,
  remaining,
  errors,
  canPayPartially,
  canPayOnCredit,
  amountDueLabel,
  onChange,
}) => {
  // Credit collects nothing on the whole bill, so it is only ever the single
  // payment; a part-paid bill just leaves its balance pending.
  const isCredit = rows.some((row) => row.paymentMode === "CREDIT");
  const canAddPayment =
    remaining > 0 && !isCredit && rows.every((row) => Number(row.amount) > 0);

  const updateRow = (id: number, patch: Partial<SplitPaymentInput>) =>
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));

  /** The new row starts at what is left; its mode is the cashier's to pick. */
  const addRow = () =>
    onChange([
      ...rows,
      {
        id: Math.max(...rows.map((row) => row.id)) + 1,
        paymentMode: "",
        amount: remaining.toFixed(2),
        referenceNo: "",
      },
    ]);

  return (
    <div className="flex flex-col gap-[20px]">
      {rows.map((row, index) => {
        const rowErrors = errors.rows[index];
        const needsReference =
          row.paymentMode !== "" && REFERENCE_MODES.includes(row.paymentMode);
        const cashUsedElsewhere = rows.some(
          (other) => other.id !== row.id && other.paymentMode === "CASH"
        );
        const isCreditRow = row.paymentMode === "CREDIT";
        // Not offered once there is a second payment.
        const modes: PaymentMode[] =
          canPayOnCredit && rows.length === 1
            ? [...COLLECTING_MODES, "CREDIT"]
            : COLLECTING_MODES;

        return (
          <div
            key={row.id}
            role="group"
            aria-label={`Payment ${index + 1}`}
            className={`flex flex-col gap-[16px] ${
              index > 0 ? "border-t border-pneutral-200 pt-[20px]" : ""
            }`}
          >
            {rows.length > 1 && (
              <div className="flex items-center justify-between">
                <span className="text-label-l4 font-semibold text-pneutral-900">
                  Payment {index + 1}
                </span>
                <button
                  type="button"
                  aria-label={`Remove payment ${index + 1}`}
                  title="Remove payment"
                  onClick={() => onChange(rows.filter((r) => r.id !== row.id))}
                  className="text-pneutral-500 hover:text-warning-500 transition-colors cursor-pointer"
                >
                  <Trash2 size={18} />
                </button>
              </div>
            )}

            <div>
              <PaymentModePicker
                modes={modes}
                value={row.paymentMode}
                disabledModes={cashUsedElsewhere ? ["CASH"] : []}
                disabledReason="Cash is already added"
                onChange={(paymentMode) =>
                  updateRow(row.id, {
                    paymentMode,
                    // A reference belongs to the mode it was typed for.
                    referenceNo:
                      paymentMode === row.paymentMode ? row.referenceNo : "",
                    // Credit collects nothing; leaving it starts afresh.
                    ...(paymentMode === "CREDIT"
                      ? { amount: "0" }
                      : isCreditRow
                      ? { amount: "" }
                      : {}),
                  })
                }
              />
              {rowErrors?.paymentMode && (
                <p className="mt-1 text-p2 text-warning-500">
                  {rowErrors.paymentMode}
                </p>
              )}
            </div>

            <Input
              label="Received Amount"
              aria-label={`Received amount for payment ${index + 1}`}
              required
              inputMode="decimal"
              placeholder="0.00"
              value={row.amount}
              onChange={(e) =>
                updateRow(row.id, { amount: sanitizeNumber(e.target.value) })
              }
              disabled={isCreditRow}
              error={rowErrors?.amount}
              hint={
                isCreditRow
                  ? "Nothing is collected on credit — the whole bill stays pending."
                  : index === 0
                  ? `${amountDueLabel}: ₹ ${formatAmount(amountDue)}`
                  : undefined
              }
            />

            {needsReference && (
              <Input
                label={
                  row.paymentMode === "CARD"
                    ? "Card Transaction ID"
                    : "UPI Reference/Transaction ID"
                }
                aria-label={`Transaction ID for payment ${index + 1}`}
                required
                value={row.referenceNo}
                maxLength={TRANSACTION_ID_MAX}
                onChange={(e) =>
                  updateRow(row.id, {
                    referenceNo: sanitizeTransactionId(e.target.value),
                  })
                }
                placeholder="UTR123456789012"
                error={rowErrors?.referenceNo}
              />
            )}
          </div>
        );
      })}

      {canPayPartially && (
        <Input
          label="Pending Amount (optional)"
          value={formatAmount(Math.max(0, remaining))}
          readOnly
          hint={
            remaining > 0
              ? `₹ ${formatAmount(remaining)} will remain pending on this bill`
              : "Bill is fully paid — nothing pending"
          }
        />
      )}

      {/* Shown live, so the cashier sees what is left before pressing anything.
          An in-patient's balance is the pending amount above. */}
      {(remaining < 0 || (remaining > 0 && !canPayPartially)) && (
        <p
          role="status"
          className="text-p4 font-semibold text-warning-600"
        >
          {remaining > 0
            ? `Remaining: ₹ ${formatAmount(remaining)}`
            : `Payments exceed the amount due by ₹ ${formatAmount(-remaining)}`}
        </p>
      )}

      {canAddPayment && (
        <button
          type="button"
          onClick={addRow}
          className="h-11 self-start px-4 rounded-[4px] border-[1.5px] border-primary-800 bg-white hover:bg-[#F8F5FF] text-primary-800 font-medium text-label-l3 flex items-center justify-center gap-2 transition-all cursor-pointer"
        >
          <Plus size={16} />
          Add New Payment
        </button>
      )}
    </div>
  );
};

export default SplitPaymentFields;
