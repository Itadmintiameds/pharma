import type {
  AddBatchPayload,
  AddPackagePayload,
  BatchExpiryKpi,
  BatchExpiryKpiResponse,
  ProductDetails,
  ProductDetailsResponse,
  ProductExpiryKpi,
  ProductExpiryKpiResponse,
  OrganizationProductStockSummaryParams,
  OrganizationProductStockSummaryResponse,
  ProductStockFilterOptions,
  ProductStockFilterOptionsResponse,
  ProductStockSummary,
  ProductStockSummaryParams,
  ProductStockSummaryResponse,
} from "@/types/ProductData";
import api from "@/utils/api";
import { handleApiError } from "@/utils/errorHandler";

/**
 * Inventory / stock APIs backing the products dashboard.
 * Both endpoints wrap their payload in a { data, message } envelope,
 * which is unwrapped here so callers get the inner value directly.
 */

// GET /product/stock-summary -> one page of the inventory list, filtered on
// the server. count in the response is the total across all pages.
// Scoped to the active location, or to `warehouseId` when one is given.
export const getProductStockSummaryPage = async (
  params: ProductStockSummaryParams,
  warehouseId?: string
): Promise<ProductStockSummaryResponse> => {
  try {
    const res = await api.get<ProductStockSummaryResponse>("product/stock-summary", {
      params,
      headers: warehouseId ? { "X-Warehouse-Id": warehouseId } : undefined,
    });
    return res.data;
  } catch (error) {
    throw handleApiError(error, "Failed to load product stock summary.");
  }
};

// Every row of /product/stock-summary (all pages), for callers that look up
// products in the full list. Scoped to the active location, or to
// `warehouseId` when one is given.
export const getProductStockSummary = async (
  warehouseId?: string
): Promise<ProductStockSummary[]> => {
  const size = 100;
  const first = await getProductStockSummaryPage({ page: 0, size }, warehouseId);
  const rows = [...(first.data ?? [])];
  const totalPages = first.totalPages ?? 1;
  // The rest of the pages at once, not one after another.
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, totalPages - 1) }, (_, i) =>
      getProductStockSummaryPage({ page: i + 1, size }, warehouseId)
    )
  );
  rest.forEach((next) => rows.push(...(next.data ?? [])));
  return rows;
};

// Out-of-stock product count for the dashboard cards: a one-row page of the
// OUT_OF_STOCK filter, read for its total.
export const getOutOfStockProductCount = async (): Promise<number> => {
  const res = await getProductStockSummaryPage({ page: 0, size: 1, status: "OUT_OF_STOCK" });
  return res.count ?? 0;
};

// GET /product/stock-summary/filter-options -> category and manufacturer
// choices for the inventory list's filters.
export const getProductStockFilterOptions = async (): Promise<ProductStockFilterOptions> => {
  try {
    const res = await api.get<ProductStockFilterOptionsResponse>(
      "product/stock-summary/filter-options"
    );
    return res.data.data;
  } catch (error) {
    throw handleApiError(error, "Failed to load product filter options.");
  }
};

// GET /product/stock-summary/organization -> one page of the organization's
// products (the whole catalog, not just the active location's), each with the
// stock held at the active pharmacy/warehouse, highest stock first, searched on
// the server. Backs the Purchase product dropdown, which loads a page at a time
// as it scrolls. count in the response is the total across all pages.
export const getOrganizationProductStockSummaryPage = async ({
  page,
  size,
  search,
}: OrganizationProductStockSummaryParams): Promise<OrganizationProductStockSummaryResponse> => {
  try {
    const res = await api.get<OrganizationProductStockSummaryResponse>(
      "product/stock-summary/organization",
      { params: { page, size, ...(search?.trim() ? { search: search.trim() } : {}) } }
    );
    return res.data;
  } catch (error) {
    throw handleApiError(error, "Failed to load product stock summary.");
  }
};

// GET /product/expiry-kpi -> aggregate counts for the stat cards.
export const getProductExpiryKpi = async (): Promise<ProductExpiryKpi> => {
  try {
    const res = await api.get<ProductExpiryKpiResponse>("product/expiry-kpi");
    return res.data.data;
  } catch (error) {
    throw handleApiError(error, "Failed to load product expiry KPIs.");
  }
};

// GET /product/batch-expiry-kpi -> aggregate batch-level counts for the stat cards.
export const getBatchExpiryKpi = async (): Promise<BatchExpiryKpi> => {
  try {
    const res = await api.get<BatchExpiryKpiResponse>("product/batch-expiry-kpi");
    return res.data.data;
  } catch (error) {
    throw handleApiError(error, "Failed to load batch expiry KPIs.");
  }
};

/**
 * POST /product/{productId}/package -> add a new package (with its first batch)
 * to an existing product. Answers with the product's *full* details, so callers
 * diff against the ids they held before the call to find what was created.
 */
export const addProductPackage = async (
  productId: string,
  payload: AddPackagePayload
): Promise<ProductDetails> => {
  try {
    const res = await api.post<ProductDetailsResponse>(
      `product/${productId}/package`,
      payload
    );
    return res.data?.data ?? (res.data as unknown as ProductDetails);
  } catch (error) {
    throw handleApiError(error, "Failed to add package.");
  }
};

/**
 * POST /product/{productId}/batch -> add batches to existing packages.
 * Takes an array and, like the package call, returns the full product details.
 */
export const addProductBatches = async (
  productId: string,
  payload: AddBatchPayload[]
): Promise<ProductDetails> => {
  try {
    const res = await api.post<ProductDetailsResponse>(
      `product/${productId}/batch`,
      payload
    );
    // This endpoint's body is an array even for a single batch.
    return res.data?.data ?? (res.data as unknown as ProductDetails);
  } catch (error) {
    throw handleApiError(error, "Failed to add batch.");
  }
};

// GET /product/{productId}/details -> packages + batches for a single product.
export const getProductDetails = async (
  productId: string
): Promise<ProductDetails> => {
  try {
    const res = await api.get<ProductDetailsResponse>(`product/${productId}/details`);
    return res.data.data;
  } catch (error) {
    throw handleApiError(error, "Failed to load product details.");
  }
};
