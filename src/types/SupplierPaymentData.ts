export interface SupplierPaymentData {
  supplierPaymentId?: number;

  supplierId: number;
  purchaseId: number;

  supplierPaymentNo?: string;
  supplierPaymentDate?: string;
  paymentMode?: string;
  paymentAmount?: number;
  transactionNo?: string;
  remarks?: string;

  createdBy?: string;
  createdAt?: string;
  modifiedBy?: string;
  modifiedAt?: string;
}

// One row of GET /supplier-payments/page: the payment plus the purchase details
// the list and its View screen show (SupplierPaymentListItemDto.java).
export interface SupplierPaymentListItem extends SupplierPaymentData {
  supplierName?: string;
  invoiceNo?: string;
  grnNo?: string;
  invoiceDate?: string;
  paymentType?: string;
  creditDays?: number;
  /** The purchase's net amount. */
  invoiceAmount?: number;
  /** Paid on the same purchase by earlier payments. */
  totalPaidBefore?: number;
}

// One page of GET /supplier-payments/page (PageResponse.java). page is zero-based.
export interface SupplierPaymentPage {
  content: SupplierPaymentListItem[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

// Query params for GET /supplier-payments/page. Empty values are left out.
export interface SupplierPaymentPageParams {
  page: number;
  size: number;
  search?: string;
  /** yyyy-mm-dd, both days included */
  fromDate?: string;
  toDate?: string;
  supplierId?: number;
  paymentMode?: string;
}

// GET /supplier-payments/filter-options: suppliers with payments here.
export interface SupplierPaymentFilterOptions {
  suppliers: { supplierId: number; supplierName: string }[];
}

export interface SupplierPaymentKpiResponse {
  totalSupplierPayable: number;
  overduePayable: number;
  supplierCredit: number;
}
