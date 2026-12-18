export interface PurchaseReturnData {
  purchaseReturnId?: number;
  pharmacyId?: string;
  warehouseId?: string | null;
  /** The purchase this return was raised against — the join back to PurchaseData. */
  purchaseId: number;
  supplierId: number;
  supplierName?: string;
  returnNo: string;
  /** The date the return was raised. Newer responses name it
   *  `purchaseReturnDate`; `returnDate` is the older spelling. */
  purchaseReturnDate?: string;
  returnDate?: string;
  /** DRAFT until posted, then CONFIRMED — or CANCELLED once reversed. */
  status?: PurchaseReturnStatus;
  grnNo?: string;
  invoiceNo?: string;
  invoiceDate?: string;
  itemCount?: number;
  returnRemarks?: string | null;
  isCancel?: boolean;
  cancelRemark?: string | null;
  cancelReason?: string | null;
  /** Why the latest revision was made — set by PUT /{id}/edit. */
  editReason?: string | null;
  /** A DRAFT the user deleted. Kept on the server, never shown in the app. */
  isDraftDeleted?: boolean;
  totalGrossAmount: number;
  totalGstAmount: number;
  totalNetAmount: number;
  purchaseReturnDetails: PurchaseReturnDetailData[];
  /** Read-only, computed on GET: the parent purchase's current balance after
   *  all its supplier payments and confirmed returns. */
  purchaseOutstandingAmount?: number | null;
  /** What the supplier owes back on the parent purchase. */
  supplierCreditAmount?: number | null;
  /** What the supplier owes back on this return — "Amount Due from Supplier". */
  amountDueFromSupplier?: number | null;

  createdBy?: string;
  createdAt?: string;
  modifiedBy?: string | null;
  modifiedAt?: string | null;
}

/** "CANCELLED" exists on the backend but is not raised from this screen yet. */
export type PurchaseReturnStatus = "DRAFT" | "CONFIRMED" | "CANCELLED";

// One page of GET /purchase-return/page (PageResponse.java). page is zero-based.
// Rows have the same shape as /allPurchaseReturn; deleted drafts are already left out.
export interface PurchaseReturnPage {
  content: PurchaseReturnData[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

// Query params for GET /purchase-return/page. fromDate / toDate are yyyy-mm-dd,
// both days included. Empty values are left out (no filter).
export interface PurchaseReturnPageParams {
  page: number;
  size: number;
  search?: string;
  supplierId?: number;
  state?: string;
  status?: PurchaseReturnStatus;
  fromDate?: string;
  toDate?: string;
}

/** The body POSTed to /purchase-return/create. Amounts are computed in the
 *  browser from the purchase lines — see utils/purchaseReturnAmounts. */
export interface PurchaseReturnCreatePayload {
  purchaseId: number;
  /** Exactly one of these two is set, matching the location header the request
   *  travels with: a warehouse-scoped user sends warehouseId, everyone else
   *  sends pharmacyId. */
  pharmacyId: string | null;
  warehouseId: string | null;
  status: PurchaseReturnStatus;
  cancelReason: string | null;
  editReason: string | null;
  totalGrossAmount: number;
  /** The returned lines' share of the purchase discount. */
  totalDiscount: number;
  totalGstAmount: number;
  totalNetAmount: number;
  purchaseReturnDetails: PurchaseReturnCreateDetail[];
  /** Set only by Delete Draft, on the update of a DRAFT — soft-deletes it. */
  isDraftDeleted?: boolean;
}

export interface PurchaseReturnCreateDetail {
  productId: string;
  batchId: string;
  purchaseReturnQuantity: number;
  /** The API takes this one as a string, unlike the paid quantity above. */
  freeReturnQuantity: string;
  returnReason: string;
  /** Undiscounted, as on the purchase line; net = gross - discount + gst. */
  grossAmount: number;
  discount: number;
  gstAmount: number;
  netAmount: number;
}

export interface PurchaseReturnDetailData {
  purchaseReturnDetailId?: number;
  productId: string;
  productName?: string;
  batchId: string;
  batchNumber?: string;
  purchaseReturnQuantity: number;
  /** The API returns this one as a string ("10") while the paid quantity above
   *  is a number, so coerce before doing arithmetic with it. */
  freeReturnQuantity?: number | string;
  returnReason?: string;
  grossAmount: number;
  gstAmount: number;
  netAmount: number;

  /** Read-only revision info. Only a line's latest revision is returned; a
   *  row saved before revisioning reads as revision 1. */
  revisionNo?: number;
  isActive?: boolean;
  previousDetailId?: number | null;

  createdBy?: string;
  createdAt?: string;
  modifiedBy?: string | null;
  modifiedAt?: string | null;
}

/** The body PUT to /purchase-return/{id}/edit. A line left out keeps its
 *  current quantities. Amounts are re-priced in the browser exactly as on
 *  create — the server does not re-cost a revised quantity on its own, so
 *  without them the return keeps the previous revision's amounts. */
export interface PurchaseReturnEditPayload {
  editReason: string;
  /** Return-level totals across every line, changed or not. */
  totalGrossAmount: number;
  totalDiscount: number;
  totalGstAmount: number;
  totalNetAmount: number;
  purchaseReturnDetails: {
    purchaseReturnDetailId: number;
    purchaseReturnQuantity: number;
    freeReturnQuantity: number;
    grossAmount: number;
    discount: number;
    gstAmount: number;
    netAmount: number;
  }[];
}
