export interface PurchaseData {
  purchaseId?: number;
  pharmacyId?: string;
  supplierId: number;
  supplierName?: string;
  grnNo: string;
  invoiceNo: string;
  invoiceDate: string;
  /** The total printed on the supplier's own invoice, as entered on Goods
   *  Receipt — not derived from the purchase lines. */
  invoiceAmount?: number;
  paymentType: string;
  creditDays?: number;
  supplierPaymentStatus: string;
  totalGrossAmount: number;
  totalDiscount: number;
  totalGst: number;
  totalNetAmount: number;
  /**
   * Computed by the backend on every GET from live supplier payments and
   * confirmed returns. Credit purchase: outstanding = net − paid − returned,
   * floored at 0, the excess being supplierCreditAmount. Cash: outstanding 0.
   */
  paidAmount?: number;
  returnedAmount?: number;
  outstandingAmount?: number | null;
  supplierCreditAmount?: number | null;
  purchaseDetails: PurchaseDetailsData[];
  /** Sent by GET /purchase/page only: per product + batch, what the returns
   *  raised against this purchase have already sent back (every return except
   *  a deleted draft, current line revisions only). */
  returnedLines?: PurchaseReturnedLine[];
}

export interface PurchaseReturnedLine {
  productId: string;
  batchId: string;
  returnedQuantity: number;
  returnedFreeQuantity: number;
}

// One page of GET /purchase/page (PageResponse.java). page is zero-based.
// Rows have the same shape as /purchase/allPurchase, plus returnedLines.
export interface PurchasePage {
  content: PurchaseData[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

// Query params for GET /purchase/page. Empty values are left out.
export interface PurchasePageParams {
  page: number;
  size: number;
  search?: string;
  supplierId?: number | null;
  /** "Cash" or "Credit". */
  paymentType?: string;
  /** "Not Returned", "Partially Returned" or "Fully Returned". */
  returnStatus?: string;
  /** yyyy-mm-dd, both days included, on the invoice date. */
  fromDate?: string;
  toDate?: string;
}

export interface PurchaseDetailsData {
  purchaseDetailsId?: number;
  productId: string;
  productName?: string;
  batchId: string;
  batchNumber?: string;
  packagingId?: number;
  packagingName?: string;
  purchaseQuantity: number;
  /** The pack the quantity was bought in ("Blister"), what it breaks down into
   *  ("Tablet") and how many of the latter are in one of the former. */
  purchaseUnit?: string;
  smallestUnit?: string;
  unitContains?: number;
  expiryDate?: string;
  /** Stock still on hand for this batch, in smallest units — returned by
   *  GET /purchase/{id} only, not by /purchase/allPurchase. Divide by
   *  unitContains to get it in purchase units. */
  availableStock?: number;
  freeUnit?: string;
  freeQuantity?: number;
  grossAmount: number;
  gst: number;
  /** The product's GST slab at the time of purchase — "5%", "28%", or the
   *  non-numeric "Exempted" slab. Absent on a purchase saved before this
   *  column existed. */
  gstPercentage?: string;
  netAmount: number;
}

