/**
 * Turning a saved bill (billing/{id}) into what the invoice screen shows.
 *
 * Shared by Sales / Billing and any other screen that opens a saved bill's
 * invoice view (e.g. the Pharma Bill Summary report), so both show exactly the
 * same figures.
 */

import {
  BillLine,
  BillTotals,
  BillingRecord,
  CustomerInfo,
  PaymentDetails,
  ReturnHistoryEntry,
} from "@/types/BillingData";
import { getBillingById } from "@/services/BillingService";
import { getUserById } from "@/services/UserManagementService";
import { ProductService } from "@/services/ProductService";
import { parseGstPercentage } from "@/utils/gst";
import { pendingAfterReturns, returnedAmountOf } from "@/utils/salesReturnAmounts";

/**
 * The payable on a saved bill: the whole-rupee figure it was settled at.
 *
 * `totalNetAmount` is the exact arithmetic and is never shown — displaying it
 * would quote a customer 302.40 for a bill that was rung up, collected and
 * stored as 302. Bills saved before the round-off columns existed have only the
 * one figure, so it stands in.
 */
export const payableOf = (bill: BillingRecord) =>
  bill.totalNetAmountAfterRoundOff ?? bill.totalNetAmount ?? 0;

/**
 * What is still owed on a saved bill. Each payment records the balance left
 * after it, so the latest one is authoritative; summing what was received is
 * only a fallback for older rows that predate the field.
 */
export const pendingOf = (bill: BillingRecord) => {
  const payments = bill.billingPayments ?? [];
  const latest = payments[payments.length - 1];

  if (latest && typeof latest.pendingAmount === "number") {
    return Math.max(0, latest.pendingAmount);
  }

  const received = payments.reduce((sum, p) => sum + (p.receivedAmount || 0), 0);
  return Math.max(0, (bill.totalNetAmount ?? 0) - received);
};

/**
 * Still owed once payments and sales returns are both counted. Returns are
 * worth odd paise, so what they leave is taken in whole rupees like the bill
 * itself; without them the balance is exact, since a payment may carry paise
 * and the API refuses anything above what is left. billing/{id} works it out as `outstandingAmount`; the
 * list endpoint does not send it, so the same figure is derived there.
 */
export const outstandingOf = (bill: BillingRecord) => {
  const outstanding =
    typeof bill.outstandingAmount === "number"
      ? bill.outstandingAmount
      : pendingAfterReturns(pendingOf(bill), bill);
  const hasReturns = (bill.returnedAmount ?? returnedAmountOf(bill)) > 0;
  return Math.max(0, hasReturns ? Math.round(outstanding) : outstanding);
};

/** A saved bill on the settle screen, with what it still owes. */
export interface SettlingBill {
  bill: BillingRecord;
  pendingAmount: number;
  /** Set when sales returns brought the pending amount down. */
  returnAdjustment?: { returnedAmount: number; pendingBeforeReturns: number };
  /** Payments entered but not recorded yet, after one of them failed. */
  initialPayment?: PaymentDetails;
}

export const toSettlingBill = (bill: BillingRecord): SettlingBill => {
  const returnedAmount = bill.returnedAmount ?? returnedAmountOf(bill);
  return {
    bill,
    pendingAmount: outstandingOf(bill),
    returnAdjustment:
      returnedAmount > 0
        ? { returnedAmount, pendingBeforeReturns: pendingOf(bill) }
        : undefined,
  };
};

/**
 * Where a settlement stands after one of its payments failed, going by the bill
 * as re-read. A payment whose reply was lost may still have been saved, so the
 * new payments on the bill are counted rather than trusting the error.
 */
export const afterFailedSettlement = (
  before: BillingRecord,
  after: BillingRecord,
  payment: PaymentDetails
): { recorded: number; isComplete: boolean; next: SettlingBill } => {
  const splits = payment.splits ?? [];
  const recorded = Math.max(
    0,
    (after.billingPayments?.length ?? 0) - (before.billingPayments?.length ?? 0)
  );
  const left = splits.slice(recorded);
  const next = toSettlingBill(after);
  return {
    recorded,
    isComplete: left.length === 0 || next.pendingAmount <= 0,
    next: {
      ...next,
      initialPayment: left.length ? { ...payment, splits: left } : undefined,
    },
  };
};

/**
 * The sales returns against a saved bill, oldest first, for the invoice's
 * payment card. Bills without the per-return list but with a returned total
 * show that total as one entry.
 */
export const returnsOf = (bill: BillingRecord): ReturnHistoryEntry[] => {
  const returns = (bill.salesReturns ?? [])
    .filter((r) => !r.status || r.status === "Completed")
    .map((r) => ({
      date: r.salesReturnDate,
      amount: r.returnAmount || 0,
      returnNo: r.salesReturnNo,
    }))
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  if (returns.length) return returns;

  const total = bill.returnedAmount ?? returnedAmountOf(bill);
  return total > 0 ? [{ date: "", amount: total }] : [];
};

/**
 * Rebuilds cart lines from a saved bill. billing/{id} carries the line whole —
 * amounts, GST rate and HSN — so the only thing derived here is the per-unit
 * MRP, because the API stores the line total rather than the unit price.
 */
export const toBillLines = (bill: BillingRecord): BillLine[] =>
  (bill.billingDetails ?? []).map((detail) => {
    const quantity = detail.billQuantity || 0;
    // Bills saved before totalMrpAmountPerUnit existed reach the same figure
    // from netAmount + discountAmount, which is what the total is.
    const lineTotal =
      detail.totalMrpAmountPerUnit ?? detail.netAmount + detail.discountAmount;
    const rate = quantity > 0 ? lineTotal / quantity : 0;

    return {
      lineId: String(detail.billingDetailsId),
      productId: detail.productId,
      productName: detail.productName,
      batchId: detail.batchId,
      batchNumber: detail.batchNumber,
      unit: detail.unit,
      hsnCode: detail.hsnNo ?? "",
      // The one field the bill does not store — read off the batch afterwards.
      expiryDate: detail.expiryDate ?? "",
      quantity,
      freeQuantity: 0,
      mrpPerUnit: rate,
      sellingPricePerUnit: rate,
      discountPercentage: detail.discountPercentage || 0,
      // Stored on the line. Older bills fall back to the rate implied by the
      // GST sitting inside the taxable value.
      gstPercentage:
        detail.gstPercentage != null
          ? parseGstPercentage(detail.gstPercentage)
          : (detail.grossAmount > 0
            ? (detail.gstAmount / detail.grossAmount) * 100
            : 0),
      availableQuantity: 0,
    };
  });

/**
 * Fills in the batch expiry, the one field a saved bill does not store — every
 * other value on the line comes straight from billing/{id}. One request per
 * distinct batch, and only for lines actually missing an expiry, so a bill of
 * five lines over two batches costs two calls. Best effort: a lookup that fails
 * leaves the cell empty rather than holding up the invoice.
 *
 * Add expiryDate to billingDetails and this whole step goes away — delete it
 * and pass toBillLines(bill) straight through.
 */
export const withBatchExpiry = async (lines: BillLine[]): Promise<BillLine[]> => {
  const missing = Array.from(
    new Set(lines.filter((l) => l.batchId && !l.expiryDate).map((l) => l.batchId))
  );
  if (missing.length === 0) return lines;

  const expiries = new Map<string, string>();
  await Promise.all(
    missing.map(async (batchId) => {
      try {
        const expiry = (await ProductService.getBatchById(batchId))?.data
          ?.expiryDate;
        if (expiry) expiries.set(batchId, expiry);
      } catch (err) {
        console.error(`Failed to read the expiry for batch ${batchId}`, err);
      }
    })
  );

  return lines.map((line) =>
    line.expiryDate
      ? line
      : { ...line, expiryDate: expiries.get(line.batchId) ?? "" }
  );
};

/**
 * The totals exactly as the bill was saved. billing/{id} returns every one of
 * them, so a bill that is being viewed shows the figures it was created with
 * rather than a fresh recompute — nothing drifts if the pricing rules change
 * later, and no arithmetic is repeated here.
 */
export const savedTotals = (bill: BillingRecord, lines: BillLine[]): BillTotals => ({
  totalItems: lines.length,
  totalQuantity: lines.reduce(
    (sum, line) => sum + line.quantity + (line.freeQuantity || 0),
    0
  ),
  // Bills saved before the column reach the same figure either way, since the
  // MRP total is only ever net plus the discount.
  grossAmount:
    bill.totalMrpAmount ??
    (bill.totalNetAmount || 0) + (bill.totalDiscountAmount || 0),
  // One stored figure already covers the per-line and bill level discounts
  // together, and each saved line carries its own share — so it goes here whole
  // and billDiscount stays zero rather than being counted twice.
  itemDiscount: bill.totalDiscountAmount || 0,
  billDiscount: 0,
  billDiscountPercentage: 0,
  taxableAmount: bill.totalGrossAmount || 0,
  gstAmount: bill.totalGstAmount || 0,
  // Stored on the bill now, rather than re-derived — an older bill has no
  // round off, which is exactly the 0 it defaults to.
  roundOff: bill.roundOffAmount ?? 0,
  netAmount: payableOf(bill),
});

/** A saved bill, ready for the invoice screen (PaymentSummary in view mode). */
export interface SavedBillView {
  invoiceNo: string;
  billDate: string;
  customer: CustomerInfo;
  lines: BillLine[];
  totals: BillTotals;
  payment: PaymentDetails;
  prescriptionUrl?: string | null;
  discountReason: string;
  authorizedByName: string;
  /** Full name of the user who raised the bill; blank if it can't be read. */
  billedBy: string;
}

/** The customer block of a saved bill, as the billing screens hold it. */
export const customerOf = (bill: BillingRecord): CustomerInfo => ({
  customerType: bill.customerType || "WALK_IN",
  customerId: bill.customerId,
  customerName: bill.customerName || "Walk-in Customer",
  mobileNo: bill.customerPhoneNo || "",
  age: "",
  gender: "",
  doctorName: bill.doctorName || "",
  referredBy: bill.doctorName || "",
  doctorId: bill.doctorId,
  address: bill.customerAddress || "",
});

/**
 * Reads a saved bill and everything its invoice view needs. Throws if the bill
 * itself can't be read; the batch expiries and the billing user are best
 * effort and never block it.
 */
export const loadSavedBill = async (billingId: number): Promise<SavedBillView> => {
  const bill = await getBillingById(billingId);
  const payment = bill.billingPayments?.[0];
  // createdBy is the billing user's raw id. Resolved before the invoice
  // renders, so a PDF capture never lands without it; a failed lookup just
  // leaves the line blank rather than blocking the bill.
  const [lines, billedBy] = await Promise.all([
    withBatchExpiry(toBillLines(bill)),
    bill.createdBy
      ? getUserById(bill.createdBy)
          .then((user) => (user?.fullName as string | undefined) ?? "")
          .catch((err) => {
            console.error("Failed to fetch the billing user:", err);
            return "";
          })
      : Promise.resolve(""),
  ]);

  return {
    invoiceNo: bill.billNo,
    billDate: bill.createdAt?.split("T")[0] ?? "",
    customer: customerOf(bill),
    lines,
    // The response carries every total, so the invoice shows what was
    // stored rather than a recompute of it.
    totals: savedTotals(bill, lines),
    payment: {
      paymentMode: payment?.paymentMode ?? "CASH",
      amountReceived: payment?.receivedAmount ?? bill.totalNetAmount,
      referenceNo: payment?.transactionId || "",
      remarks: "",
      changeDue: 0,
      pendingAmount: outstandingOf(bill),
      // Each payment taken against the bill, for the invoice's payment card.
      history: (bill.billingPayments ?? []).map((p) => ({
        date: p.paymentDate || p.createdAt || bill.createdAt || "",
        amount: p.receivedAmount || 0,
        paymentMode: p.paymentMode,
      })),
      // And each sales return, which comes off what is owed.
      returns: returnsOf(bill),
    },
    // Whatever was uploaded against the bill, so the invoice screen can
    // offer it beside Print.
    prescriptionUrl: bill.prescriptionUrl,
    // Only set on bills that carried a discount.
    discountReason: bill.discountReason ?? "",
    authorizedByName: bill.discountAuthorizedBy ?? "",
    billedBy,
  };
};
