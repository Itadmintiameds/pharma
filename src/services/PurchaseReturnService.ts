import api from '@/utils/api';
import { handleApiError } from '@/utils/errorHandler';
import {
  PurchaseReturnCreatePayload,
  PurchaseReturnData,
  PurchaseReturnEditPayload,
  PurchaseReturnPage,
  PurchaseReturnPageParams,
} from '@/types/PurchaseReturnData';

// Fetch all purchase returns for the selected pharmacy. A deleted draft is
// dropped here rather than on each screen, so it neither appears in the list
// nor counts towards what has already been returned on a purchase.
export const getAllPurchaseReturn = async (): Promise<PurchaseReturnData[]> => {
  try {
    const response = await api.get('/purchase-return/allPurchaseReturn');
    return (response.data ?? []).filter(
      (item: PurchaseReturnData) => !item.isDraftDeleted
    );
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch purchase returns.');
  }
};

// Purchase return list screen: one page of returns, filtered on the server.
// The edit / edit draft / view screens keep using getAllPurchaseReturn, because
// they total what is already returned across every return of a purchase. (The
// add screen's picker gets those totals per row from /purchase/page instead.)
// GET /purchase-return/page -> PurchaseReturnController#getPurchaseReturnPage
export const getPurchaseReturnPage = async ({
  page,
  size,
  search,
  supplierId,
  state,
  status,
  fromDate,
  toDate,
}: PurchaseReturnPageParams): Promise<PurchaseReturnPage> => {
  try {
    const response = await api.get('/purchase-return/page', {
      params: {
        page,
        size,
        ...(search?.trim() ? { search: search.trim() } : {}),
        ...(supplierId != null ? { supplierId } : {}),
        ...(state ? { state } : {}),
        ...(status ? { status } : {}),
        ...(fromDate ? { fromDate } : {}),
        ...(toDate ? { toDate } : {}),
      },
    });
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch purchase returns.');
  }
};

// Fetch one purchase return with its current (latest-revision) lines
export const getPurchaseReturnById = async (
  purchaseReturnId: number | string
): Promise<PurchaseReturnData> => {
  try {
    const response = await api.get(`/purchase-return/${purchaseReturnId}`);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to fetch the purchase return.');
  }
};

// Revise line quantities on a return. Each changed line is saved as a new
// revision; a CONFIRMED return also has its stock squared up by the server.
export const editPurchaseReturn = async (
  purchaseReturnId: number | string,
  payload: PurchaseReturnEditPayload
): Promise<PurchaseReturnData> => {
  try {
    const response = await api.put(`/purchase-return/${purchaseReturnId}/edit`, payload);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to save the purchase return edit.');
  }
};

// Cancel a saved return with the reason given. The pharmacy / warehouse
// header is added by the api client. Returns the return as CANCELLED.
export const cancelPurchaseReturn = async (
  purchaseReturnId: number | string,
  cancelReason: string
): Promise<PurchaseReturnData> => {
  try {
    const response = await api.put(`/purchase-return/${purchaseReturnId}/cancel`, {
      cancelReason,
    });
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to cancel the purchase return.');
  }
};

// Raise a purchase return — as a DRAFT, or CONFIRMED to post it
export const createPurchaseReturn = async (
  payload: PurchaseReturnCreatePayload
): Promise<PurchaseReturnData> => {
  try {
    const response = await api.post('/purchase-return/create', payload);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to create the purchase return.');
  }
};

// Update a return that is still a DRAFT — saving it again as a draft, or
// posting it by sending status CONFIRMED. Editing a CONFIRMED return is a
// separate flow (/{id}/edit) and does not go through here.
export const updatePurchaseReturn = async (
  purchaseReturnId: number | string,
  payload: PurchaseReturnCreatePayload
): Promise<PurchaseReturnData> => {
  try {
    const response = await api.put(`/purchase-return/${purchaseReturnId}`, payload);
    return response.data;
  } catch (error) {
    throw handleApiError(error, 'Failed to update the purchase return.');
  }
};
