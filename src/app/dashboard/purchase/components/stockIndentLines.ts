import { getProductDetails } from "@/services/InventoryService";
import type { PurchaseDetail } from "@/store/usePurchaseStore";
import type { StockIndent } from "@/types/StockIndentData";
import {
  packageSmallestUnitName,
  type ProductBatchDetails,
  type ProductDetails,
} from "@/types/ProductData";
import { isGstExempted, parseGstPercentage } from "@/utils/gst";

/** A requested product that couldn't become an invoice line, and why. */
export interface SkippedIndentLine {
  productName: string;
  reason: string;
}

export interface StockIndentLinesResult {
  lines: PurchaseDetail[];
  skipped: SkippedIndentLine[];
}

const allBatches = (details: ProductDetails): ProductBatchDetails[] => [
  ...(details.packages?.flatMap((pkg) => pkg.batches ?? []) ?? []),
  ...(details.unassignedBatches ?? []),
];

const expiryTime = (batch: ProductBatchDetails) => {
  const t = Date.parse(batch.expiryDate);
  return Number.isFinite(t) ? t : 0;
};

/**
 * The batch an indent line is priced and booked against: one under the
 * requested package, preferring an unexpired batch with the latest expiry
 * (the freshest stock on hand), else the latest-expiring one at all.
 */
const pickBatch = (
  details: ProductDetails,
  packagingId?: string
): ProductBatchDetails | undefined => {
  const pkgBatches = packagingId
    ? details.packages?.find((p) => p.packagingId === packagingId)?.batches ?? []
    : [];
  const candidates = pkgBatches.length ? pkgBatches : allBatches(details);
  if (!candidates.length) return undefined;

  const byLatestExpiry = [...candidates].sort((a, b) => expiryTime(b) - expiryTime(a));
  const now = Date.now();
  return byLatestExpiry.find((b) => expiryTime(b) > now) ?? byLatestExpiry[0];
};

/**
 * Turns a Stock Indent's requested products into purchase invoice lines, so a
 * Goods Receipt linked to an indent can go straight to the Invoice Summary.
 *
 * Requested quantity is taken as the purchase quantity (in purchase units),
 * priced at the chosen batch's per-purchase-unit price, the same costing the
 * Add Stock flow uses. A product with no batch to book against can't become a
 * line (/purchase/create needs a batchId) and is reported in `skipped`.
 */
export const buildLinesFromStockIndent = async (
  indent: StockIndent
): Promise<StockIndentLinesResult> => {
  const requested = (indent.stockIndentDetails ?? []).filter(
    (d) => d.productId && Number(d.requestedQty) > 0
  );

  const results = await Promise.all(
    requested.map(async (item) => {
      const name = item.productName || item.productId;
      try {
        const details = await getProductDetails(item.productId);
        const batch = pickBatch(details, item.packagingId);
        if (!batch) {
          return { skipped: { productName: name, reason: "no batch available" } };
        }

        const pkg = details.packages?.find((p) => p.packagingId === batch.packagingId);
        const variant = pkg
          ? `1x${pkg.purchaseUnitContains} ${packageSmallestUnitName(pkg)}`.trim()
          : "";

        const purchaseQuantity = Number(item.requestedQty);
        const purchasePrice = Number(batch.purchasePrice || 0);
        const gstPercentage = parseGstPercentage(details.gstPercentage);
        const grossAmount = purchaseQuantity * purchasePrice;
        const gst = (grossAmount * gstPercentage) / 100;

        const line: PurchaseDetail = {
          productId: item.productId,
          productName: details.productName || name,
          brandName: details.brandName || "",
          batchId: batch.batchId,
          batchNumber: batch.batchNumber,
          packagingId: batch.packagingId,
          expiryDate: batch.expiryDate,
          hsnCode: details.hsnNo || "",
          variant,
          purchasePrice,
          mrp: Number(batch.mrp || 0),
          gstPercentage,
          isGstExempted: isGstExempted(details.gstPercentage),
          freeQty: "0",
          freeQtyUnit: "",
          purchaseQuantity,
          grossAmount,
          gst,
          netAmount: grossAmount + gst,
        };
        return { line };
      } catch {
        return { skipped: { productName: name, reason: "product details could not be loaded" } };
      }
    })
  );

  const lines: PurchaseDetail[] = [];
  const skipped: SkippedIndentLine[] = [];
  const seenBatches = new Set<string>();
  for (const r of results) {
    if (r.skipped) {
      skipped.push(r.skipped);
    } else if (r.line) {
      // Two indent lines landing on one batch would be one stock row claimed
      // twice — merge the quantities instead.
      const key = `${r.line.productId}|${r.line.batchId}`;
      const existing = seenBatches.has(key)
        ? lines.find((l) => `${l.productId}|${l.batchId}` === key)
        : undefined;
      if (existing) {
        existing.purchaseQuantity += r.line.purchaseQuantity;
        existing.grossAmount += r.line.grossAmount;
        existing.gst += r.line.gst;
        existing.netAmount += r.line.netAmount;
      } else {
        seenBatches.add(key);
        lines.push(r.line);
      }
    }
  }

  return { lines, skipped };
};
