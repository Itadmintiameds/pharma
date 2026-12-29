// How an allocation was initiated. allocationMode is a plain String column/field on
// the backend (no enum there), so these short codes are a frontend-only convention.
export type AllocationMode = "myself" | "requirement";

// Source/destination of a stock movement. Mirrors LocationType.java.
export type LocationType = "WAREHOUSE" | "PHARMACY";

// Lifecycle of a warehouse distribution / stock transfer. Mirrors DistributionStatus.java.
export type DistributionStatus =
  | "DISTRIBUTION_CREATED"
  | "PRODUCTS_DISPATCHED"
  | "STOCK_RECEIVED"
  | "STOCK_REJECTED";

// Mirrors WarehouseDistributionLineResponse.ProductInfo.
export interface WarehouseDistributionLineProductInfo {
  productId: string;
  productName: string;
  brandName?: string;
  hsnNo?: string;
  gstPercentage?: number;
}

// Mirrors WarehouseDistributionLineResponse.PackagingInfo.
export interface WarehouseDistributionLinePackagingInfo {
  packagingId: string;
  purchaseUnit: string;
  /** Smallest/base unit (e.g. Tablet). Shown instead of purchaseUnit for pharmacy transfers. */
  purchaseSmallestUnit?: string;
  purchaseUnitContains?: number;
}

// Mirrors WarehouseDistributionLineResponse.BatchInfo.
export interface WarehouseDistributionLineBatchInfo {
  batchId: string;
  batchNumber: string;
  manufacturingDate?: string;
  expiryDate?: string;
  mrp?: number;
  sellingPrice?: number;
  purchasePrice?: number;
  rackLocation?: string;
}

// Mirrors WarehouseDistributionLineResponse.java — one allocation line as the API
// returns it (WarehouseDistributionDetails.java plus nested product/packaging/batch
// info, so the frontend can render a line without extra lookups).
export interface WarehouseDistributionLineData {
  warehouseDistributionDetailsId?: number;
  productId: string;
  packagingId?: string;
  batchId?: string;
  issueQuantity: number;
  dispatchedQuantity?: number;
  receivedQuantity?: number | null;
  damagedQuantity?: number | null;
  remarks?: string;
  dispatchRemarks?: string | null;
  receiveRemarks?: string | null;
  product?: WarehouseDistributionLineProductInfo;
  packaging?: WarehouseDistributionLinePackagingInfo;
  batch?: WarehouseDistributionLineBatchInfo;
}

// Mirrors WarehouseDistributionStatusResponse.java — one entry of a distribution's
// status history (created / dispatched / received / rejected).
export interface WarehouseDistributionStatusData {
  warehouseDistributionStatusId?: number;
  status: DistributionStatus;
  createdBy?: string;
  createdAt?: string;
}

// Mirrors WarehouseDistributionResponse.java — the API's shape for one distribution:
// WarehouseDistribution.java plus the source/destination store names resolved
// server-side, its lines and its full status history (oldest first).
export interface WarehouseDistributionData {
  warehouseDistributionId?: number;
  allocationMode?: AllocationMode;
  allocationNo: string;
  allocationDate?: string;
  distributionType?: string;
  reference?: string;
  remarks?: string;
  stockIndentId?: number | null;
  purchaseInvoiceNo?: string | null;
  sourceType: LocationType;
  sourceId: string;
  sourceName?: string;
  destinationType: LocationType;
  destinationId: string;
  destinationName?: string;
  allocationRequestedBy?: string;
  currentStatus?: DistributionStatus;
  lines?: WarehouseDistributionLineData[];
  statuses?: WarehouseDistributionStatusData[];
  createdBy?: string;
  createdAt?: string;
}

// Relative to the acting warehouse: it either shipped the allocation (OUTGOING)
// or is receiving it (INCOMING). Mirrors the direction values set in
// WarehouseDistributionServiceImpl's summary mapping.
export type DistributionDirection = "OUTGOING" | "INCOMING";

// Mirrors WarehouseDistributionSummaryResponse.java — one row of the distribution
// list endpoints (warehouse/list, warehouse/source, warehouse/destination): both
// ends already resolved to their store name, and quantity totals broken out by
// stage (issued vs. actually dispatched vs. actually received, since a partial
// dispatch/receipt can make these differ), with no per-line detail.
export interface WarehouseDistributionSummaryData {
  warehouseDistributionId: number;
  allocationNo: string;
  direction: DistributionDirection;
  fromType: LocationType;
  fromId: string;
  fromStore: string;
  toType: LocationType;
  toId: string;
  toStore: string;
  productsCount: number;
  totalIssueQuantity: number;
  totalDispatchedQuantity: number;
  totalReceivedQuantity: number;
  currentStatus: DistributionStatus;
  allocationDate?: string;
}

// Alias for the stock-receipt screens, named before this type was consolidated
// with the Transfer Explorer list's — same shape, kept as one definition so the
// two can't drift apart again.
export type WarehouseDistributionSummary = WarehouseDistributionSummaryData;

// One page of GET /warehouse/distribution/warehouse/list, /source or /destination
// (PageResponse.java). page is zero-based.
export interface WarehouseDistributionSummaryPage {
  content: WarehouseDistributionSummary[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

// Query params for GET /warehouse/distribution/warehouse/source and /destination.
// status is the current DistributionStatus; fromDate / toDate are yyyy-mm-dd, both
// days included. Empty values are left out (no filter).
export interface DistributionPageParams {
  page: number;
  size: number;
  search?: string;
  status?: DistributionStatus;
  fromDate?: string;
  toDate?: string;
}

// Query params for GET /warehouse/distribution/warehouse/list (Transfer Explorer):
// the same filters as the source / destination lists plus exact store ids, as
// /warehouse/list/filter-options lists them. Empty values are left out.
export interface WarehouseDistributionListParams extends DistributionPageParams {
  sourceId?: string;
  destinationId?: string;
}

// One store in a Transfer Explorer store dropdown. name is null when the
// warehouse / pharmacy no longer exists.
export interface DistributionStoreOption {
  type: LocationType;
  id: string;
  name: string | null;
}

// GET /warehouse/distribution/warehouse/list/filter-options: every store at either
// end of the current warehouse's transfer list.
export interface WarehouseDistributionFilterOptions {
  sourceStores: DistributionStoreOption[];
  destinationStores: DistributionStoreOption[];
}

// Stat-card figures for the Stock Receipt dashboard, computed server-side against
// the current store as destination ("today" measured on the backend clock).
// GET /warehouse/distribution/warehouse/destination/kpi.
export interface WarehouseDistributionReceiptKpi {
  pendingReceipts: number;
  receivedToday: number;
  productsReceivedToday: number;
}

// Stat-card figures for the Inter-Store Transfer dashboard, computed server-side
// against the current store as source. Each count is a lifecycle bucket:
// readyToDispatch = DISTRIBUTION_CREATED, pendingReceipt = PRODUCTS_DISPATCHED,
// completed = STOCK_RECEIVED.
// GET /warehouse/distribution/warehouse/source/kpi.
export interface WarehouseDistributionTransferKpi {
  readyToDispatch: number;
  pendingReceipt: number;
  completed: number;
}

// Stat-card figures for the Transfer Explorer, computed server-side over the
// distributions the current store requested/originated.
// GET /warehouse/distribution/warehouse/requested-by/kpi.
export interface WarehouseDistributionKpi {
  totalTransfers: number;
  completed: number;
  pending: number;
  readyToDispatch: number;
}

// Mirrors WarehouseDistributionLineRequest.java — one allocation line to be issued.
export interface WarehouseDistributionLineRequest {
  productId: string;
  packagingId?: string;
  batchId?: string;
  issueQuantity: number;
}

// Mirrors WarehouseDistributionRequest.java — payload for POST /warehouse/distribution/create.
export interface CreateWarehouseDistributionRequest {
  allocationMode?: AllocationMode;
  distributionType?: string;
  reference?: string;
  remarks?: string;
  stockIndentId?: number;
  purchaseInvoiceNo?: string;
  sourceType: LocationType;
  sourceId: string;
  destinationType: LocationType;
  destinationId: string;
  lines: WarehouseDistributionLineRequest[];
}

// Mirrors StockIndentInvoiceResponse.java — a Stock Indent found by its number on
// the Create Allocation form, with the invoice no of the purchase that fulfilled it
// (null when no purchase is linked to the indent yet).
// Mirrors StockIndentInvoiceProductResponse.java — one line of the purchase linked to
// a Stock Indent. Every quantity is in base units (divide by unitContains for purchase
// units); requested/allocated/pending are per product across the whole indent.
export interface StockIndentInvoiceProduct {
  productId: string;
  productName: string;
  packagingId?: string | null;
  batchId?: string | null;
  batchNo?: string | null;
  expiryDate?: string | null;
  purchaseUnit?: string | null;
  smallestUnit?: string | null;
  unitContains: number;
  purchasedQty: number;
  requestedQty: number;
  allocatedQty: number;
  pendingQty: number;
  availableQty: number;
}

export interface StockIndentInvoice {
  stockIndentId: number;
  stockIndentNo: string;
  fromPharmacyId: string;
  fromPharmacyName?: string | null;
  purchaseInvoiceNo?: string | null;
}

// Mirrors WarehouseDistributionDispatchLineRequest.java — how much of one issued
// line actually left the source store, keyed by the line's warehouseDistributionDetailsId.
export interface DispatchWarehouseDistributionLineRequest {
  warehouseDistributionDetailsId: number;
  dispatchedQuantity: number;
  remarks?: string | null;
}

// Mirrors WarehouseDistributionDispatchRequest.java — payload for
// POST /warehouse/distribution/{distributionId}/dispatch.
export interface DispatchWarehouseDistributionRequest {
  lines: DispatchWarehouseDistributionLineRequest[];
}

// Mirrors WarehouseDistributionReceiveLineRequest.java — the received/damaged outcome
// for one dispatched line, keyed by the line's warehouseDistributionDetailsId.
export interface ReceiveWarehouseDistributionLineRequest {
  warehouseDistributionDetailsId: number;
  receivedQuantity: number;
  damagedQuantity: number;
  remarks?: string | null;
}

// Mirrors WarehouseDistributionReceiveRequest.java — payload for
// POST /warehouse/distribution/{distributionId}/receive.
export interface ReceiveWarehouseDistributionRequest {
  lines: ReceiveWarehouseDistributionLineRequest[];
}
