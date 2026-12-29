import api from '@/utils/api';
import { handleApiError } from '@/utils/errorHandler';
import {
  BillLine,
  BillingRecord,
  CreateBillingPayload,
  CustomerInfo,
  PaymentDetails,
  PaymentSplit,
  SettlePaymentPayload,
} from '@/types/BillingData';
import {
  billDiscountBothWays,
  gstWithin,
  lineBreakdown,
  roundToRupee,
  type DiscountType,
} from '@/utils/billingTotals';

/** Amounts go over the wire at two decimals. */
const money = (value: number) => Number((value || 0).toFixed(2));

interface BuildPayloadArgs {
  customer: CustomerInfo;
  lines: BillLine[];
  payment: PaymentDetails;
  /** The bill level discount as entered on the billing screen. */
  billDiscountValue: number;
  discountType: DiscountType;
  /** Why the discount was given, and the name of who authorized it. */
  discountReason?: string;
  discountAuthorizedBy?: string;
}

/**
 * Shapes the cart for billing/create. The bill level discount is spread across
 * the lines first, so every line carries its own share and the totals are just
 * the sum of the lines.
 */
export const buildBillingPayload = ({
  customer,
  lines,
  payment,
  billDiscountValue,
  discountType,
  discountReason,
  discountAuthorizedBy,
}: BuildPayloadArgs): CreateBillingPayload => {
  // An amount is converted against the cart's MRP total, then every line
  // carries that same percentage on top of its own discount.
  const cartMrpTotal = lines.reduce(
    (sum, line) => sum + line.quantity * (line.mrpPerUnit ?? 0),
    0
  );
  const billDiscount = billDiscountBothWays(
    cartMrpTotal,
    billDiscountValue,
    discountType
  );

  const billingDetails = lines.map((line) => {
    const row = lineBreakdown(line, billDiscount.percentage);

    // Each figure is derived from the ones already rounded, rather than rounded
    // independently off the exact arithmetic. Rounding them all separately left
    // mrp - discount a paisa off net, and gross + gst a paisa off net again.
    const totalMrpAmountPerUnit = money(row.grossAmount);
    const discountAmount = money(row.discountAmount);
    // What the customer pays for the line.
    const netAmount = money(totalMrpAmountPerUnit - discountAmount);
    // The GST inside that net — extracted, never added to it.
    const gstAmount = money(gstWithin(netAmount, line.gstPercentage || 0));

    return {
      productId: line.productId,
      batchId: line.batchId,
      unit: String(line.unit || ''),
      billQuantity: line.quantity,
      // The line total: MRP x qty, before the discount. Named "PerUnit" by the
      // API, but it is the whole line.
      totalMrpAmountPerUnit,
      // grossAmount carries the *taxable* value, not MRP x qty: MRP is
      // tax-inclusive, so the pre-tax figure is what is worth storing.
      grossAmount: money(netAmount - gstAmount),
      discountPercentage: money(row.discountPercentage),
      discountAmount,
      gstAmount,
      netAmount,
    };
  });

  // Every total is a straight sum of the lines, so the header always reconciles
  // with the rows it was built from — and inherits their invariants:
  // totalMrpAmount - totalDiscountAmount = totalNetAmount, and
  // totalGrossAmount + totalGstAmount = totalNetAmount.
  const totalMrpAmount = billingDetails.reduce(
    (sum, d) => sum + d.totalMrpAmountPerUnit,
    0
  );
  const totalGrossAmount = billingDetails.reduce((sum, d) => sum + d.grossAmount, 0);
  const totalGstAmount = billingDetails.reduce((sum, d) => sum + d.gstAmount, 0);
  const totalDiscountAmount = billingDetails.reduce(
    (sum, d) => sum + d.discountAmount,
    0
  );
  // Taxable + GST. Identical to the sum of the line nets, by construction, and
  // sent as-is: totalNetAmount is the arithmetic, to the paisa.
  const totalNetAmount = money(totalGrossAmount + totalGstAmount);
  // What the customer actually hands over — the bill settled in whole rupees.
  const totalNetAmountAfterRoundOff = roundToRupee(totalNetAmount);
  // Signed, and 0 when the net was already whole: negative where the bill
  // rounds down (302.40 -> 302 gives -0.40), positive where it rounds up.
  const roundOffAmount = money(totalNetAmountAfterRoundOff - totalNetAmount);

  // The discount as a share of what it was actually taken off: the MRP total.
  const totalDiscountPercentage =
    totalMrpAmount > 0 ? (totalDiscountAmount / totalMrpAmount) * 100 : 0;
  // Against the rounded figure, not the exact one. Taking ₹302 for a ₹302.40
  // bill is settled in full, and measuring the balance against 302.40 would
  // leave 40 paise outstanding and file the bill as PARTIAL.
  const pendingAmount = Math.max(
    0,
    totalNetAmountAfterRoundOff - (payment.amountReceived || 0)
  );

  // One record per payment, each carrying the balance left after it — so 150
  // cash then 9 UPI on a bill of 159 records 9 pending, then 0.
  const splits = payment.splits?.length
    ? payment.splits
    : [
        {
          paymentMode: payment.paymentMode,
          amount: payment.amountReceived || 0,
          referenceNo: payment.referenceNo,
        },
      ];
  let collected = 0;
  const billingPayments = splits.map((split) => {
    collected = money(collected + split.amount);
    return {
      paymentMode: split.paymentMode,
      // Cash has no reference of its own.
      transactionId: split.referenceNo || null,
      receivedAmount: money(split.amount),
      pendingAmount: money(Math.max(0, totalNetAmountAfterRoundOff - collected)),
    };
  });

  return {
    // An existing customer is referenced by id alone; a new one is created from
    // the name and phone the counter typed. `patientNumber` only travels when
    // it isn't already on the record — the billing screen clears it otherwise.
    ...(customer.customerId
      ? { customerId: customer.customerId }
      : {
          customerName: customer.customerName,
          customerPhoneNo: customer.mobileNo,
        }),
    ...(customer.patientNumber ? { patientNumber: customer.patientNumber } : {}),
    ...(customer.visitNumber ? { opIpNumber: customer.visitNumber } : {}),
    customerType: (customer.customerType || 'WALK_IN') as CreateBillingPayload['customerType'],
    ...(customer.doctorId ? { doctorId: customer.doctorId } : {}),
    ...(customer.address ? { customerAddress: customer.address } : {}),
    // PAID when nothing is owed, UNPAID when nothing was handed over, and
    // PARTIAL in between.
    paymentType:
      pendingAmount <= 0
        ? 'PAID'
        : (payment.amountReceived || 0) > 0
          ? 'PARTIAL'
          : 'UNPAID',

    totalMrpAmount: money(totalMrpAmount),
    totalGrossAmount: money(totalGrossAmount),
    totalDiscountPercentage: money(totalDiscountPercentage),
    totalDiscountAmount: money(totalDiscountAmount),
    totalGstAmount: money(totalGstAmount),
    totalNetAmount,
    roundOffAmount,
    totalNetAmountAfterRoundOff,
    ...(discountReason?.trim() ? { discountReason: discountReason.trim() } : {}),
    ...(discountAuthorizedBy?.trim()
      ? { discountAuthorizedBy: discountAuthorizedBy.trim() }
      : {}),

    billingDetails,
    billingPayments,
  };
};

/** Prescriptions are capped at 5 MB. */
export const PRESCRIPTION_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Attaches the prescription to a saved bill. Multipart, one field named `file`.
 */
export const uploadPrescription = async (
  billingId: number | string,
  file: File
): Promise<{ billingId: number; prescriptionUrl: string }> => {
  if (file.size > PRESCRIPTION_MAX_BYTES) {
    throw new Error('Prescription must be 5 MB or smaller.');
  }

  const form = new FormData();
  form.append('file', file);

  try {
    // Let the browser set the multipart boundary.
    const response = await api.post(`/billing/${billingId}/prescription`, form, {
      headers: { 'Content-Type': undefined },
    });
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to upload the prescription.');
  }
};

/** Settles what is still owed on a saved bill. */
export const settleBillingPayment = async (
  billingId: number | string,
  payload: SettlePaymentPayload
) => {
  try {
    const response = await api.post(`/billing/${billingId}/payment`, payload);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to record the payment.');
  }
};

/**
 * Records several payments against a saved bill, in order. The endpoint takes
 * one at a time, so this stops at the first failure and says how many went
 * through; the ones before it are saved and must not be sent again.
 */
export const settleBillingPayments = async (
  billingId: number | string,
  splits: PaymentSplit[]
): Promise<{ recorded: number; error?: Error }> => {
  for (let i = 0; i < splits.length; i++) {
    try {
      await settleBillingPayment(billingId, {
        paymentMode: splits[i].paymentMode,
        transactionId: splits[i].referenceNo || null,
        receivedAmount: money(splits[i].amount),
      });
    } catch (err) {
      return {
        recorded: i,
        error: err instanceof Error ? err : new Error('Failed to record the payment.'),
      };
    }
  }
  return { recorded: splits.length };
};

export const createBilling = async (payload: CreateBillingPayload) => {
  try {
    const response = await api.post('/billing/create', payload);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to create the bill.');
  }
};

/**
 * Payments in the order they were taken. The API does not promise an order, and
 * the last one is read as the balance still owed on the bill.
 */
const withOrderedPayments = (bill: BillingRecord): BillingRecord => ({
  ...bill,
  billingPayments: [...(bill.billingPayments ?? [])].sort(
    (a, b) => a.paymentId - b.paymentId
  ),
});

/** Every bill for the selected pharmacy (X-Pharmacy-Id header). */
export interface BillingPage {
  content: BillingRecord[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface BillingDashboardSummary {
  today: { billCount: number; revenue: number; pendingPayments: number };
  salesOverview: {
    salesByDay: { date: string; sales: number; billCount: number }[];
    paymentStatus: { status: 'PAID' | 'PARTIAL' | 'UNPAID'; label: string; count: number }[];
    patientVisits: { customerType: string; label: string; count: number }[];
  };
}

export const getBillingDashboardSummary = async (): Promise<BillingDashboardSummary> => {
  try {
    const response = await api.get('/billing/dashboardSummary');
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch billing dashboard summary.');
  }
};

export const getAllBillings = async (): Promise<BillingRecord[]> => {
  try {
    const response = await api.get('/billing/allBilling');
    return response.data ?? [];
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch bills.');
  }
};

export const getBillingPage = async (params: { page: number; size: number; search?: string }): Promise<BillingPage> => {
  try {
    const response = await api.get('/billing/allBilling', { params });
    return {
      ...response.data,
      content: (response.data?.content ?? []).map(withOrderedPayments),
    };
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch bills.');
  }
};

/** Bills of the selected pharmacy whose customer has this phone number, newest
 *  first. Anonymous walk-in bills have no customer and never match. */
export const getAllBillingsByPhoneNumber = async (
  phoneNo: string
): Promise<BillingRecord[]> => {
  try {
    const response = await api.get('/billing/byPhoneNumber', { params: { phoneNo } });
    return (response.data ?? []).map(withOrderedPayments);
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch bills for this phone number.');
  }
};

/** Looks up a pharmacy-scoped bill by its printed bill number. */
export const getBillingByBillNo = async (billNo: string): Promise<BillingRecord | null> => {
  try {
    const response = await api.get('/billing/byBillNo', { params: { billNo } });
    return response.data ? withOrderedPayments(response.data) : null;
  } catch (error) {
    throw handleApiError(error, 'Failed to find the bill.');
  }
};

/** One bill with its lines and payments. */
export const getBillingById = async (
  billingId: number | string
): Promise<BillingRecord> => {
  try {
    const response = await api.get(`/billing/${billingId}`);
    return withOrderedPayments(response.data);
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch the bill.');
  }
};
