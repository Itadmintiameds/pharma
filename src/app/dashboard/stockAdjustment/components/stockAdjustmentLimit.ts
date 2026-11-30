import { getAllPurchases } from "@/services/PurchaseServiceNew";
import { AdjustableBatch } from "./stockAdjustmentDraft";

/**
 * Where the current location's stock of a batch came in from:
 *  - "receipt": a pharmacy under centralized inventory — stock only arrives
 *    through Warehouse Receipt.
 *  - "purchase": a single pharmacy / multi-location without a warehouse, or the
 *    warehouse itself — stock arrives through Purchase.
 */
export type StockSource = "receipt" | "purchase";

/** The most an actual count can be: everything of the batch that came in. */
export interface ReceivedLimit {
  source: StockSource;
  /** In purchase units, like every quantity on the adjustment screens. */
  quantity: number;
}

const round2 = (value: number) => Number(value.toFixed(2));

const sameText = (a?: string, b?: string) =>
  Boolean(a) && Boolean(b) && a!.trim().toLowerCase() === b!.trim().toLowerCase();

/** Paid quantity is in purchase units; free stock may be entered in either unit. */
const receivedThroughPurchases = async (batch: AdjustableBatch) => {
  const purchases = await getAllPurchases();

  let purchaseUnits = 0;
  purchases.forEach((purchase) => {
    (purchase.purchaseDetails ?? []).forEach((detail) => {
      if (detail.batchId !== batch.batchId) return;
      const perPack = Number(detail.unitContains) > 0 ? Number(detail.unitContains) : batch.unitContains;
      const free = Number(detail.freeQuantity) || 0;
      const freeInSmallestUnits =
        sameText(detail.freeUnit, detail.smallestUnit) &&
        !sameText(detail.freeUnit, detail.purchaseUnit);
      purchaseUnits +=
        (Number(detail.purchaseQuantity) || 0) + (freeInSmallestUnits ? free / perPack : free);
    });
  });
  return round2(purchaseUnits);
};

/** Stock that came in through Warehouse Receipt is not capped — only purchased stock is. */
export const fetchReceivedLimit = async (
  batch: AdjustableBatch,
  source: StockSource
): Promise<ReceivedLimit | null> =>
  source === "receipt"
    ? null
    : { source, quantity: await receivedThroughPurchases(batch) };

export const receivedLimitError = (limit: ReceivedLimit, unit: string) => {
  const qty = unit ? `${limit.quantity} ${unit}` : String(limit.quantity);
  return `Cannot exceed ${qty} purchased for this batch.`;
};
