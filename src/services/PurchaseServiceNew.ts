import api from '@/utils/api';
import { handleApiError } from '@/utils/errorHandler';
import { PurchaseData, PurchasePage, PurchasePageParams } from '@/types/PurchaseData';

// Fetch all purchases for the selected pharmacy. Still used where every
// purchase is needed (dashboards, supplier payment, stock adjustment limits);
// the Goods Receipt list and the purchase return picker use getPurchasePage.
export const getAllPurchases = async (): Promise<PurchaseData[]> => {
  try {
    const response = await api.get('/purchase/allPurchase');
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch purchases.');
  }
};

// Goods Receipt list and purchase return picker: one page of purchases,
// newest first, searched and filtered on the server.
// GET /purchase/page -> PurchaseController#getPurchasePage
export const getPurchasePage = async ({
  page,
  size,
  search,
  supplierId,
  paymentType,
  returnStatus,
  fromDate,
  toDate,
}: PurchasePageParams): Promise<PurchasePage> => {
  try {
    const response = await api.get('/purchase/page', {
      params: {
        page,
        size,
        ...(search?.trim() ? { search: search.trim() } : {}),
        ...(supplierId != null ? { supplierId } : {}),
        ...(paymentType ? { paymentType } : {}),
        ...(returnStatus ? { returnStatus } : {}),
        ...(fromDate ? { fromDate } : {}),
        ...(toDate ? { toDate } : {}),
      },
    });
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch purchases.');
  }
};

// Fetch one purchase with its lines — unlike /allPurchase, this one carries
// the stock still on hand for each batch
export const getPurchaseById = async (
  purchaseId: number | string
): Promise<PurchaseData> => {
  try {
    const response = await api.get(`/purchase/${purchaseId}`);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch the purchase.');
  }
};

