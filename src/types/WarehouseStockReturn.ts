export interface WarehouseReturn {
  warehouseReturnId: number;
  fromPharmacyId?: string;
  toWarehouseId?: string;
  stockReturnNo?: string;
  stockReturnDate?: string;
  stockReturnType?: string;
  stockReturnStatus?: StockReturnStatus;
  totalReturnProducts?: number;
  totalReturnQuantity?: number;
  totalReceivedQuantity?: number;
  totalNotReceivedQuantity?: number;
  isDelete?: boolean;
  warehouseReturnDetails?: WarehouseReturnDetails[];
}

export interface WarehouseReturnDetails {
  warehouseReturnDetailId: number;
  productId?: number;
  batchId?: number;
  returnQuantity?: number;
  dispatchQuantity?: number;
  receivedQuantity?: number;
  notReceivedQuantity?: number;
  returnReason?: string;
}

/** GET /warehouse-return/getAll. page is zero-based. */
export interface WarehouseReturnPage {
  content: WarehouseReturn[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface WarehouseReturnPageParams {
  /** Zero-based. */
  page: number;
  /** Server default 20, maximum 100. */
  size: number;
  /** Stock return no., or a product name / batch no. on any line. */
  search?: string;
  /** "Damaged – Inter-Store Transfer" or "Pharmacy Inventory"; omit for all. */
  stockReturnType?: string;
  /** "Draft", "Pending Receipt" or "Complete"; omit for all. */
  status?: string;
  /** yyyy-MM-dd, both days included. */
  fromDate?: string;
  toDate?: string;
  /** Warehouse callers only: returns sent by this pharmacy. */
  fromPharmacyId?: string;
}

export interface WarehouseReturnReceivePayload {
  totalReceivedQuantity: number;
  totalNotReceivedQuantity: number;
  warehouseReturnDetails: WarehouseReturnDetails[];
}

export enum StockReturnStatus {
  DRAFT = 'Draft',
  PENDING_RECEIPT = 'Pending Receipt',
  COMPLETE = 'Complete',
}