export type StockAdjustmentType = "INCREASE" | "DECREASE";

export interface StockAdjustmentData {
  stockAdjustmentId?: number;

  pharmacyId?: string;
  warehouseId?: string;

  productId: string;
  productName?: string;
  batchId: string;
  batchNumber?: string;

  stockAdjustmentNo?: string;
  stockAdjustmentDate?: string;
  actualStockQty: number;
  adjustmentQty: number;
  adjustmentType: StockAdjustmentType;
  adjustmentValue?: number;
  stockAdjustmentReason?: string;
  stockAdjustmentRemarks?: string;

  createdBy?: string;
  createdAt?: string;
  modifiedBy?: string;
  modifiedAt?: string;
}

/** GET /stock-adjustment/allStockAdjustment. page is zero-based. */
export interface StockAdjustmentPage {
  content: StockAdjustmentData[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface StockAdjustmentPageParams {
  /** Zero-based. */
  page: number;
  size: number;
  /** Adjustment no., product name or batch no. */
  search?: string;
  /** Exact reason; omit for all. */
  reason?: string;
}

export interface StockAdjustmentKpiResponse {
  totalStockAdjustments: number;
  totalStockValue: number;
}
