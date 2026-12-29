"use client";

/**
 * Step 2 of the POS flow — collect the payment against the cart built in
 * Billing, then hand the finished bill to BillingPaymentInvoice.
 * Designed according to the high-fidelity Payment POS specifications.
 */

import React, { useState } from "react";
import {
  BillLine,
  BillTotals,
  CustomerInfo,
  PaymentDetails,
  PaymentSplit,
} from "@/types/BillingData";
import { formatAmount } from "@/utils/billingTotals";
import {
  splitRemaining,
  toPaise,
  validateSplitPayments,
  type SplitPaymentErrors,
} from "@/app/schema/BillingSchema";
import { showToast } from "@/app/components/common/Toast";
import { BACK_BUTTON, PRIMARY_BUTTON } from "./billingButtons";
import SplitPaymentFields, { type PaymentRow } from "./SplitPaymentFields";

interface BillingPaymentProps {
  customer: CustomerInfo;
  lines: BillLine[];
  totals: BillTotals;
  /** Back to the cart with everything intact. */
  onBack: () => void;
  /** The buttons stay disabled until a returned promise settles. */
  onGenerateInvoice: (payment: PaymentDetails) => void | Promise<void>;
  /** The payment entered before, when coming back from the invoice — or, when
   *  settling, the payments that are still to be recorded. */
  initialPayment?: PaymentDetails;
  /**
   * "settle" collects what is still owed on a saved bill instead of billing a
   * new cart — the amount due is `pendingAmount` rather than the whole net.
   */
  mode?: "create" | "settle";
  pendingAmount?: number;
  billNo?: string;
  /**
   * Settle only: set when sales returns against the bill brought
   * `pendingAmount` down from what the payments alone leave owing.
   */
  returnAdjustment?: { returnedAmount: number; pendingBeforeReturns: number };
}

/**
 * Only an admitted patient may leave a balance on the bill — in part through
 * any mode, or in full by billing it to credit. Everyone else pays up front.
 */
const PARTIAL_PAYMENT_CUSTOMER_TYPES = ["IP_PATIENT"];

const NO_SPLIT_ERRORS: SplitPaymentErrors = { rows: [], total: "" };

/**
 * One cash payment: for the whole bill, which is all most bills need, or left
 * blank for an in-patient, who may hand over only part of it. The payments
 * entered before come back instead, unless the bill has changed since or a
 * balance they left is no longer allowed.
 */
const initialPaymentRows = (
  amountDue: number,
  canPayPartially: boolean,
  previous?: PaymentDetails
): PaymentRow[] => {
  const rows = (previous?.splits ?? []).map((split, index) => ({
    id: index + 1,
    paymentMode: split.paymentMode,
    amount: split.amount.toFixed(2),
    referenceNo: split.referenceNo,
  }));
  const pending = previous?.pendingAmount ?? 0;
  const stillFits =
    rows.length > 0 &&
    toPaise(splitRemaining(rows, amountDue)) === toPaise(pending) &&
    (canPayPartially || pending === 0);
  return stillFits
    ? rows
    : [
        {
          id: 1,
          paymentMode: "CASH",
          amount: canPayPartially ? "" : amountDue.toFixed(2),
          referenceNo: "",
        },
      ];
};

const BillingPayment: React.FC<BillingPaymentProps> = ({
  customer,
  lines,
  totals,
  onBack,
  onGenerateInvoice,
  initialPayment,
  mode = "create",
  pendingAmount,
  billNo,
  returnAdjustment,
}) => {
  const isSettling = mode === "settle";
  /** Settling clears the outstanding balance; billing clears the whole net. */
  const amountDue = isSettling ? pendingAmount ?? 0 : totals.netAmount;

  // Walk-ins and outpatients pay in full; an admitted patient may pay in part
  // through any mode, and the balance is carried as the pending amount.
  const canPayPartially = PARTIAL_PAYMENT_CUSTOMER_TYPES.includes(
    customer.customerType
  );
  // Credit is billing with nothing collected, so it has nothing to offer a
  // screen whose whole purpose is collecting an outstanding balance.
  const canPayOnCredit = canPayPartially && !isSettling;

  const [paymentRows, setPaymentRows] = useState<PaymentRow[]>(() =>
    initialPaymentRows(amountDue, canPayPartially, initialPayment)
  );
  const [splitErrors, setSplitErrors] =
    useState<SplitPaymentErrors>(NO_SPLIT_ERRORS);
  const [isSubmitting, setIsSubmitting] = useState(false);
  /** What is still owed after these payments. */
  const splitLeft = splitRemaining(paymentRows, amountDue);

  /**
   * The summary rows above Net Amount. Taxable and GST are the tax split of
   * what is being paid — MRP is tax-inclusive, so the GST was extracted out of
   * the net rather than added to it, hence no sign against it. Total is the MRP
   * value of the lines before any discount, so the card reads as
   * Total - Discount = Net Amount. GST is an amount only, since lines can sit
   * on different slabs.
   */
  const SUMMARY_ROWS = [
    { label: "Taxable", sign: "", value: totals.taxableAmount },
    { label: "GST", sign: "", value: totals.gstAmount },
    // Sum of the lines' totals (MRP x qty), so Total - Discount = Net Amount.
    // A display row only.
    { label: "Total", sign: "", value: totals.grossAmount },
    {
      label: "Discount",
      sign: "(-)",
      value: totals.itemDiscount + totals.billDiscount,
    },
  ];

  /**
   * An in-patient may pay a new bill in part or not at all; everyone else has
   * to clear it. Only a bill discounted to nothing has nothing to collect.
   */
  const handleGenerate = async () => {
    const next = validateSplitPayments(
      paymentRows,
      amountDue,
      canPayPartially,
      !isSettling && (canPayPartially || amountDue <= 0)
    );
    setSplitErrors(next);

    if (next.rows.some((row) => Object.values(row).some(Boolean))) {
      showToast.error("Please correct the highlighted fields.");
      return;
    }
    if (next.total) {
      showToast.error(next.total);
      return;
    }

    const splits: PaymentSplit[] = paymentRows.flatMap((row) =>
      row.paymentMode === ""
        ? []
        : [
            {
              paymentMode: row.paymentMode,
              amount: toPaise(Number(row.amount)) / 100,
              referenceNo: row.referenceNo.trim(),
            },
          ]
    );

    // Held while saving: a second click would record the payments twice.
    setIsSubmitting(true);
    try {
      await onGenerateInvoice({
        paymentMode: splits[0].paymentMode,
        amountReceived: (toPaise(amountDue) - toPaise(splitLeft)) / 100,
        referenceNo: splits[0].referenceNo,
        remarks: "",
        changeDue: 0,
        pendingAmount: splitLeft,
        splits,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col justify-between gap-6 text-pneutral-900 min-h-[700px] pb-12 w-full">
      <div className="flex flex-col gap-5">
        {/* Top Title */}
        <div className="text-[24px] font-semibold tracking-normal text-[#1E1E1D]">
          {isSettling ? `Settle Payment${billNo ? ` — ${billNo}` : ""}` : "Billing POS"}
        </div>

        {/* Sales returns already taken off what is owed on this bill */}
        {isSettling && returnAdjustment && (
          <div
            role="status"
            className="flex w-full flex-col gap-xxsm rounded-2xl border border-info-300 bg-info-50 p-md"
          >
            <p className="text-label-l4 font-semibold text-pneutral-900">
              This bill has been partially returned
            </p>
            <p className="text-p3 font-regular text-pneutral-700">
              Sales returns worth ₹ {formatAmount(returnAdjustment.returnedAmount)} have
              been adjusted against this bill. Pending amount reduced from ₹{" "}
              {formatAmount(returnAdjustment.pendingBeforeReturns)} to ₹{" "}
              {formatAmount(amountDue)}.
            </p>
          </div>
        )}

        {/* Main Columns - items-stretch guarantees equal height for both cards */}
        <div className="flex flex-col lg:flex-row gap-6 items-stretch w-full">
          {/* Left Card: Payment Mode & Details */}
          <div className="flex-1 w-full rounded-[16px] border border-[#D5D5D4] bg-white p-[20px] shadow-sm flex flex-col gap-[20px] h-auto">
            {/* Heading */}
            <div className="text-[18px] font-semibold text-[#1E1E1D]">
              Payment Mode
            </div>

            <SplitPaymentFields
              rows={paymentRows}
              amountDue={amountDue}
              remaining={splitLeft}
              errors={splitErrors}
              canPayPartially={canPayPartially}
              canPayOnCredit={canPayOnCredit}
              amountDueLabel={isSettling ? "Pending" : "Amount due"}
              onChange={(rows) => {
                setPaymentRows(rows);
                setSplitErrors(NO_SPLIT_ERRORS);
              }}
            />
          </div>

          {/* Right Card: Billing Summary — self-start so it keeps its own height
              however tall the payment mode card beside it grows. */}
          <div className="w-full lg:w-[321.25px] self-start shrink-0 rounded-[16px] border border-[#D5D5D4] bg-white p-4 shadow-sm flex flex-col gap-2 h-auto">
            <div className="h-6 font-body text-p5 font-bold leading-8 text-pneutral-800">
              Billing Summary
            </div>

            {SUMMARY_ROWS.map((row) => (
              <div key={row.label} className="flex h-8 items-center gap-3">
                <span className="w-[108px] shrink-0 font-body text-p4 font-normal leading-8 text-pneutral-800">
                  {row.label}
                </span>
                {/* The sign sits centred between the two columns. */}
                <span className="flex-1 text-center font-body text-p4 font-normal leading-8 text-pneutral-800">
                  {row.sign}
                </span>
                <span className="min-w-[73px] shrink-0 text-right font-body text-p4 font-normal leading-8 text-pneutral-800">
                  ₹ {formatAmount(row.value)}
                </span>
              </div>
            ))}

            {/* No rule above it — the weight and colour carry the emphasis. */}
            <div className="flex h-8 items-center gap-3">
              <span className="w-[142px] shrink-0 font-heading text-h5 font-semibold text-secondary-700">
                Net Amount
              </span>
              <span className="min-w-[118px] flex-1 text-right font-heading text-h5 font-semibold text-secondary-700">
                ₹ {formatAmount(totals.netAmount)}
              </span>
            </div>

            {/* Settling shows what has already been collected and what the
                customer still owes — the balance this screen clears. */}
            {isSettling && (
              <>
                <div className="flex h-8 items-center gap-3">
                  <span className="w-[108px] shrink-0 font-body text-p4 font-normal leading-8 text-pneutral-800">
                    Already Paid
                  </span>
                  <span className="min-w-[73px] flex-1 text-right font-body text-p4 font-normal leading-8 text-pneutral-800">
                    ₹ {formatAmount(Math.max(0, totals.netAmount - amountDue))}
                  </span>
                </div>

                <div className="flex h-8 items-center gap-3">
                  <span className="w-[142px] shrink-0 font-heading text-h5 font-semibold text-secondary-700">
                    Pending Amount
                  </span>
                  <span className="min-w-[118px] flex-1 text-right font-heading text-h5 font-semibold text-secondary-700">
                    ₹ {formatAmount(amountDue)}
                  </span>
                </div>
              </>
            )}

            {/* What is being taken on this screen, updated as it is typed. */}
            <div className="flex h-8 items-center gap-3">
              <span className="w-[108px] shrink-0 font-body text-p4 font-normal leading-8 text-pneutral-800">
                {isSettling ? "Paying Now" : "Total Paid"}
              </span>
              <span className="min-w-[73px] flex-1 text-right font-body text-p4 font-normal leading-8 text-pneutral-800">
                ₹ {formatAmount((toPaise(amountDue) - toPaise(splitLeft)) / 100)}
              </span>
            </div>

            <div
              className={`flex h-8 items-center gap-3 font-body text-p4 font-semibold leading-8 ${
                splitLeft === 0 ? "text-pneutral-800" : "text-warning-600"
              }`}
            >
              <span className="w-[108px] shrink-0">
                {canPayPartially && !isSettling ? "Pending" : "Remaining"}
              </span>
              <span className="min-w-[73px] flex-1 text-right">
                ₹ {formatAmount(Math.max(0, splitLeft))}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Action Buttons */}
      <div className="flex h-14 items-center justify-between w-full pt-8 mt-auto">
        <button
          type="button"
          onClick={onBack}
          disabled={isSubmitting}
          className={`${BACK_BUTTON} w-[108px] shrink-0`}
        >
          Back
        </button>
        <button
          type="button"
          onClick={handleGenerate}
          disabled={isSubmitting}
          className={`${PRIMARY_BUTTON} w-[219px] shrink-0`}
        >
          {!isSettling
            ? "Generate Invoice"
            : isSubmitting
            ? "Recording..."
            : "Record Payment"}
        </button>
      </div>
    </div>
  );
};

export default BillingPayment;
